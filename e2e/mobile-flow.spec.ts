import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";

// Phone-first launch flow, end to end in a real browser with the backend
// mocked by route interception (no API server needed):
//   landing → signup → login → create link → share UI → checkout "Pay with wallet".
// Runs under the iphone-13 (WebKit) and pixel-7 (Chromium) projects.

const LINK_ID = "11111111-1111-4111-8111-111111111111";
const DEST = "G" + "A".repeat(55);
const ISSUER = "G" + "B".repeat(55);
const MERCHANT = { name: "Ada's Bakery", email: "ada@example.com", stellar_base_address: DEST, status: "active" };
const PAY_URI =
  `web+stellar:pay?destination=${DEST}&amount=12.5&asset_code=USDC&asset_issuer=${ISSUER}` +
  `&memo=4242&memo_type=MEMO_ID&network_passphrase=Test%20SDF%20Network%20%3B%20September%202015`;

interface MockState {
  authed: boolean;
  links: Array<Record<string, unknown>>;
  fee: string;
  payUriStatus: number;
  calls: string[];
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

async function setSessionCookie(context: BrowserContext, baseURL: string) {
  // The edge proxy only checks the cookie's presence; real auth is /auth/me.
  await context.addCookies([{ name: "konfirm_session", value: "e2e", url: baseURL }]);
}

async function mockBackend(page: Page, context: BrowserContext, baseURL: string, state: MockState) {
  await page.route("**/api/backend/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api\/backend/, "");
    state.calls.push(`${req.method()} ${path}`);

    if (path === "/auth/me") {
      return state.authed ? json(route, { merchant: MERCHANT }) : json(route, { message: "Unauthorized" }, 401);
    }
    if (path === "/auth/signup" && req.method() === "POST") {
      state.authed = true;
      await setSessionCookie(context, baseURL);
      return json(route, { merchant: { ...MERCHANT, status: "pending" } }, 201);
    }
    if (path === "/auth/login" && req.method() === "POST") {
      state.authed = true;
      await setSessionCookie(context, baseURL);
      return json(route, { merchant: MERCHANT });
    }
    if (path === "/auth/logout") {
      state.authed = false;
      return json(route, {});
    }
    if (path === "/links" && req.method() === "POST") {
      const body = req.postDataJSON() as { amount_usdc: string; currency: string; description?: string };
      state.links.unshift({
        id: LINK_ID,
        amount_usdc: body.amount_usdc,
        currency: body.currency,
        description: body.description ?? null,
        active: true,
        created_at: new Date().toISOString(),
        use_count: 0,
      });
      return json(route, { id: LINK_ID }, 201);
    }
    if (path === "/links/mine") return json(route, state.links);
    if (path === "/payments/mine" || path === "/payments/mine/pending") return json(route, []);
    if (path === "/fees/owed") return json(route, { totals: [] });
    if (path === `/links/${LINK_ID}/public`) {
      return json(route, {
        id: LINK_ID,
        merchant_name: MERCHANT.name,
        description: "Birthday cake",
        amount_usdc: "12.5000000",
        currency: "USDC",
        fee_usdc: state.fee,
        stellar_base_address: DEST,
        active: true,
        expires_at: null,
      });
    }
    if (path === `/links/${LINK_ID}/sessions` && req.method() === "POST") return json(route, {}, 201);
    if (path.startsWith(`/links/${LINK_ID}/sessions/`)) return json(route, { confirmed: false, payment: null });
    if (path === "/payments/pay-uri") {
      if (state.payUriStatus !== 200) {
        return json(
          route,
          {
            statusCode: 400,
            message:
              "this link carries a platform fee and cannot be paid via a SEP-7 QR code; use the prepared-transaction checkout instead",
          },
          state.payUriStatus,
        );
      }
      return json(route, { uri: PAY_URI });
    }
    return json(route, { message: `unmocked ${req.method()} ${path}` }, 501);
  });
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "page should not scroll horizontally").toBeLessThanOrEqual(1);
}

async function expectTapTarget(page: Page, locator: ReturnType<Page["locator"]>) {
  const box = await locator.boundingBox();
  expect(box, "tap target should be visible").not.toBeNull();
  expect(box!.height, "tap target ≥ 44px tall").toBeGreaterThanOrEqual(44);
}

function freshState(): MockState {
  return { authed: false, links: [], fee: "0", payUriStatus: 200, calls: [] };
}

test.describe("phone launch flow", () => {
  test("landing → signup → login → create link → share → checkout Pay with wallet", async ({
    page,
    context,
    baseURL,
  }) => {
    const state = freshState();
    await mockBackend(page, context, baseURL!, state);

    // Landing
    await page.goto("/");
    await expect(page.getByRole("link", { name: /get started|sign up|create/i }).first()).toBeVisible();
    await expectNoHorizontalScroll(page);

    // Signup
    await page.goto("/signup");
    await page.getByLabel("Business name").fill(MERCHANT.name);
    const email = page.getByLabel("Email");
    await expect(email).toHaveAttribute("type", "email");
    await expect(email).toHaveAttribute("autocomplete", "email");
    await email.fill(MERCHANT.email);
    await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
    await page.getByLabel("Your Stellar payout address").fill(DEST);
    await expectNoHorizontalScroll(page);
    await expectTapTarget(page, page.getByRole("button", { name: "Create account" }));
    await page.getByRole("button", { name: "Create account" }).click();
    // First run lands on the create-link page, with the verify-email reminder.
    await expect(page).toHaveURL(/\/new\?welcome=verify-email/);
    await expect(page.getByText(/open the link in it to verify/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Request a payment" })).toBeVisible();
    await expectNoHorizontalScroll(page);

    // Log out of the mock and log back in through /login with a return path.
    state.authed = false;
    await context.clearCookies();
    await page.goto("/new");
    await expect(page).toHaveURL(/\/login\?next=%2Fnew/);
    await expect(page.getByLabel("Email")).toHaveAttribute("autocomplete", "username");
    await page.getByLabel("Email").fill(MERCHANT.email);
    await page.getByLabel("Password", { exact: true }).fill("correct horse battery");
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/new$/);

    // Create a link
    await page.getByRole("button", { name: "USDC" }).click();
    const amount = page.getByLabel("Payment amount");
    await expect(amount).toHaveAttribute("inputmode", "decimal");
    await amount.fill("12.5");
    await page.getByLabel("What's it for?").fill("Birthday cake");
    await expectNoHorizontalScroll(page);
    await page.getByRole("button", { name: "Create payment link" }).click();
    await expect(page.getByRole("heading", { name: "Link ready" })).toBeVisible();
    const linkInput = page.getByLabel("Payment link");
    await expect(linkInput).toHaveValue(new RegExp(`/pay/${LINK_ID}$`));

    // Share UI: native share when available, copy fallback otherwise — never absent.
    const share = page.getByTestId("share-link");
    await expect(share).toBeVisible();
    await expect(share).toHaveText(/Share link|Copy link/);
    await expectTapTarget(page, share);
    await expectNoHorizontalScroll(page);

    // /links shows it
    await page.goto("/links");
    await expect(page.getByRole("heading", { name: "My payment links" })).toBeVisible();
    await expect(page.getByText("Birthday cake")).toBeVisible();
    await expectNoHorizontalScroll(page);

    // /activity renders
    await page.goto("/activity");
    await expect(page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create a payment link" })).toBeVisible();
    await expectNoHorizontalScroll(page);

    // Payer opens the link on a phone
    await page.goto(`/pay/${LINK_ID}`);
    const payWithWallet = page.getByRole("link", { name: "Pay with wallet" });
    await expect(payWithWallet).toBeVisible();
    const href = await payWithWallet.getAttribute("href");
    expect(href).toMatch(/^web\+stellar:pay\?/);
    expect(href).toContain(`destination=${DEST}`);
    await expectTapTarget(page, payWithWallet);
    await expect(page.getByRole("button", { name: "Show QR code" })).toBeVisible();
    await expectNoHorizontalScroll(page);

    // The payer flow never needed the Freighter extension.
    expect(state.calls).toContain("GET /payments/pay-uri");
    expect(state.calls.some((c) => c.includes("prepare-tx"))).toBe(false);
  });

  test("fee-carrying link: no dead wallet button, desktop instructions instead", async ({ page, context, baseURL }) => {
    const state = { ...freshState(), fee: "0.1250000", payUriStatus: 400 };
    await mockBackend(page, context, baseURL!, state);
    await page.goto(`/pay/${LINK_ID}`);
    await expect(page.getByText(/can't be paid from a phone wallet link or QR code/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Pay with wallet" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Copy page link" })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test("auth pages fit a 360px-wide phone", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await mockBackend(page, context, baseURL!, freshState());
    for (const path of ["/", "/signup", "/login", "/forgot-password", "/reset-password?token=abc", "/verify-email"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expectNoHorizontalScroll(page);
    }
    await context.close();
  });

  test("installable: manifest and apple-touch-icon are served", async ({ page, request }) => {
    await page.goto("/");
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(manifestHref).toBeTruthy();
    const manifest = await (await request.get(manifestHref!)).json();
    expect(manifest).toMatchObject({ short_name: "Konfirm", display: "standalone", start_url: "/activity" });
    const sizes = manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}:${i.purpose ?? "any"}`);
    expect(sizes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
    for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
    const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
    expect((await request.get(apple!)).ok()).toBe(true);
  });
});
