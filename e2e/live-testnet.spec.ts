import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, expect, test, type Page } from "@playwright/test";

// LIVE end-to-end against a real local stack (API + Postgres + reconciler) on
// Stellar TESTNET. Skipped unless E2E_LIVE=1; driven by
// /Users/mac/konfirm/launch/e2e/run.sh, which provides:
//   PLAYWRIGHT_BASE_URL   the running `next start`
//   E2E_MAIL_DIR          where the local mail sink stores messages (JSON {to, subject, text})
//   E2E_MERCHANT_ADDRESS  a fresh friendbot-funded payout account (public key only)
//   E2E_STELLAR_HELPER    launch/e2e/stellar.cjs (acts as the payer's wallet)
//   BACKEND_DIR           for the helper's @stellar/stellar-sdk
//   E2E_RESULT_FILE       timings + tx hash are written here
//
// Core user moment: landing → signup → verify email (real token from the real
// mail) → login → create an XLM link → share UI → payer opens the checkout on
// a phone in a fresh context → "Pay with wallet" SEP-7 href → a wallet pays
// exactly that → checkout shows "Konfirmed" (from the reconciler via the API)
// → merchant /activity lists the payment.

const LIVE = process.env.E2E_LIVE === "1";
const KONFIRM_BUDGET_MS = Number(process.env.E2E_KONFIRM_BUDGET_MS ?? 120_000);

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required for the live e2e`);
  return v;
}

// The token is read from the stored mail and never printed.
async function waitForVerifyPath(mailDir: string, to: string, timeoutMs = 30_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const f of readdirSync(mailDir).filter((n) => n.endsWith(".json"))) {
      const m = JSON.parse(readFileSync(join(mailDir, f), "utf8")) as { to: string; text: string };
      if (m.to.toLowerCase() !== to.toLowerCase()) continue;
      const match = m.text.match(/\/verify-email\?token=([A-Za-z0-9_\-.%]+)/);
      if (match) return `/verify-email?token=${match[1]}`;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no verification mail for ${to} within ${timeoutMs}ms`);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "page should not scroll horizontally").toBeLessThanOrEqual(1);
}

test.describe("live testnet: phone merchant → phone payer → Konfirmed", () => {
  test.skip(!LIVE, "set E2E_LIVE=1 (run via launch/e2e/run.sh)");
  test.setTimeout(6 * 60_000);

  test("signup → verify → login → link → share → SEP-7 pay → Konfirmed → activity", async ({ page, context, browser, browserName }) => {
    const mailDir = env("E2E_MAIL_DIR");
    const merchantAddress = env("E2E_MERCHANT_ADDRESS");
    const helper = env("E2E_STELLAR_HELPER");
    const email = `e2e+${Date.now()}@example.com`;
    const password = `pw-${Math.random().toString(36).slice(2)}-${Date.now()}`;
    const t: Record<string, number> = { start: Date.now() };

    // Landing
    await page.goto("/");
    await expect(page.getByRole("link", { name: /get started|sign up|create/i }).first()).toBeVisible();
    await expectNoHorizontalScroll(page);

    // Signup (real API)
    await page.goto("/signup");
    await page.getByLabel("Business name").fill("E2E Bakery");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Your Stellar payout address").fill(merchantAddress);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/activity\?welcome=verify-email/, { timeout: 20_000 });
    t.signed_up = Date.now();

    // Verify email with the real token from the real mail
    const verifyPath = await waitForVerifyPath(mailDir, email);
    await page.goto(verifyPath);
    await expect(page.getByText("Email verified")).toBeVisible({ timeout: 15_000 });
    await expect(page, "token is stripped from the address bar").not.toHaveURL(/token=/);
    t.verified = Date.now();

    // Fresh login through ?next=
    await context.clearCookies();
    await page.goto("/new");
    await expect(page).toHaveURL(/\/login\?next=%2Fnew/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/new$/, { timeout: 15_000 });
    t.logged_in = Date.now();

    // Create an XLM link (a friendbot payer can pay it with no trustline)
    await page.getByRole("button", { name: "XLM" }).click();
    await page.getByLabel("Payment amount").fill("1.25");
    await page.getByLabel("What's it for?").fill("E2E croissant");
    await page.getByRole("button", { name: "Create payment link" }).click();
    await expect(page.getByRole("heading", { name: "Link ready" })).toBeVisible({ timeout: 15_000 });
    const linkUrl = await page.getByLabel("Payment link").inputValue();
    const linkPath = new URL(linkUrl).pathname;
    expect(linkPath).toMatch(/^\/pay\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId("share-link")).toHaveText(/Share link|Copy link/);
    await expectNoHorizontalScroll(page);
    t.link_created = Date.now();

    // Payer: a different phone, fresh context (no merchant cookies)
    const payerCtx = await browser.newContext({ ...devices["iPhone 13"] });
    const payer = await payerCtx.newPage();
    await payer.goto(linkPath);
    const payWithWallet = payer.getByRole("link", { name: "Pay with wallet" });
    await expect(payWithWallet).toBeVisible({ timeout: 20_000 });
    const href = (await payWithWallet.getAttribute("href")) ?? "";
    expect(href).toMatch(/^web\+stellar:pay\?/);
    expect(href).toContain(`destination=${merchantAddress}`);
    expect(href).toContain("memo_type=MEMO_ID");
    expect(href).toContain("network_passphrase=Test%20SDF%20Network");
    await expectNoHorizontalScroll(payer);
    t.checkout_ready = Date.now();

    // The wallet: parse exactly that URI and submit it on testnet
    const out = execFileSync(process.execPath, [helper, "pay", merchantAddress], {
      input: href,
      env: { ...process.env },
      encoding: "utf8",
      timeout: 120_000,
    });
    const paid = JSON.parse(out.trim().split("\n").pop()!) as { hash: string; ledger: number; submitted_at: number; amount: string };
    expect(paid.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(paid.amount).toMatch(/^1\.25/);
    t.submitted = paid.submitted_at;
    t.horizon_accepted = Date.now();

    // Checkout flips to Konfirmed only when the backend (reconciler) says so
    await expect(payer.getByText("Konfirmed", { exact: true })).toBeVisible({ timeout: KONFIRM_BUDGET_MS });
    t.konfirmed_seen = Date.now();
    await expect(payer.getByRole("link", { name: /stellar\.expert/i })).toHaveAttribute("href", new RegExp(paid.hash));
    await payerCtx.close();

    // Merchant sees it on /activity
    await page.goto("/activity");
    await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
    const row = page.locator(".payment-row").first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row.locator(".badge")).toHaveText("paid");
    // The amount the link asked for, in its own asset — not the USD equivalent.
    await expect(row.locator(".payment-amount")).toHaveText(/1\.25(0*)?\s*XLM/);
    await expectNoHorizontalScroll(page);
    t.activity_seen = Date.now();

    const result = {
      hash: paid.hash,
      ledger: paid.ledger,
      browser: browserName,
      timings_ms: {
        signup_to_link_created: t.link_created - t.signed_up,
        checkout_open_to_submit: t.submitted - t.checkout_ready,
        submit_to_horizon_ok: t.horizon_accepted - t.submitted,
        submit_to_konfirmed_on_checkout: t.konfirmed_seen - t.submitted,
        link_created_to_konfirmed: t.konfirmed_seen - t.link_created,
        total: t.activity_seen - t.start,
      },
    };
    if (process.env.E2E_RESULT_FILE) writeFileSync(process.env.E2E_RESULT_FILE, JSON.stringify(result, null, 2));
    console.log(`[live-e2e] ${JSON.stringify(result)}`);
  });
});
