# konfirm-frontend

The customer- and merchant-facing pages for [Konfirm](https://github.com/Konfirm-xyz/konfirm-backend), a non-custodial payment processor on Stellar.

Sibling repos: [konfirm-backend](https://github.com/Konfirm-xyz/konfirm-backend) (the API this app calls, now a pure JSON API with no page-serving of its own) and [konfirm-contracts](https://github.com/Konfirm-xyz/konfirm-contracts) (Soroban contracts, not yet in the live request path).

## Branch protection on `main`

`main` is protected so CI results actually gate merges. The settings live in GitHub (not in this repo), so they must be applied once by a maintainer with admin access:

```bash
gh api -X PUT repos/Konfirm-xyz/konfirm-frontend/branches/main/protection \
  -H "Accept: application/vnd.github+json" \
  -f 'required_status_checks[strict]=true' \
  -f 'required_status_checks[contexts][]=build' \
  -f 'enforce_admins=false' \
  -f 'required_pull_request_reviews[required_approving_review_count]=1' \
  -f 'restrictions='
```

This requires a pull request with at least one approval and a passing `build` check before anything lands on `main`. `enforce_admins=false` keeps an admin bypass available for hotfixes, matching the team's current direct-push workflow. Verify with:

```bash
gh api repos/Konfirm-xyz/konfirm-frontend/branches/main/protection
```

A `200` response listing `build` under `required_status_checks.contexts` confirms the gate is active.

## Pages

| Route | File | Purpose |
|---|---|---|
| `/signup` | `src/app/signup/page.tsx` | Merchant account creation — business name, email, password, Stellar payout address |
| `/login` | `src/app/login/page.tsx` | Merchant login |
| `/new` | `src/app/new/page.tsx` | Create a payment link — amount, XLM/USDC/EURC toggle, description |
| `/pay/:linkId` | `src/app/pay/[linkId]/page.tsx` | Checkout — Freighter *or* a SEP-7 QR code / tappable link for any Stellar mobile wallet, whichever the payer finishes first |
| `/activity` | `src/app/activity/page.tsx` | Merchant dashboard — live payment feed, polls every 3s, per-asset totals |
| `/cashout` | `src/app/cashout/page.tsx` | Fiat off-ramp — real SEP-10/SEP-24 flow against Stellar's reference anchor |
| `/forgot-password` | `src/app/forgot-password/page.tsx` | Requests a password-reset email. Gives the same reply whether or not the account exists |
| `/reset-password` | `src/app/reset-password/page.tsx` | Sets a new password from the emailed link. Reached only with a `?token=` |
| `/get-test-usdc` | `src/app/get-test-usdc/page.tsx` | Pulls test USDC from the reference anchor via Freighter, then forwards it to whatever wallet you're actually testing checkout with — not part of the merchant product. Needs the backend's `ENABLE_TESTNET_FAUCET=true`; off in production |
| `/referrals` | `src/app/referrals/page.tsx` | Merchant referral link, promo-rate status, and a table of referred merchants |
| `/referral-promo` | `src/app/referral-promo/page.tsx` | Public referral promo page, linked from the landing footer |
| `/links` | `src/app/links/page.tsx` | All payment links for the signed-in merchant — amount, description, active/inactive status, and creation date |
| `/docs` | `src/app/docs/page.tsx` | Developer docs for technically-inclined merchants — the link/payment/checkout data model and the on-chain flow. No auth required; read-only, public |

### Admin

A separate, admin-only section — a fully distinct identity from merchant auth (own login, own session cookie), not a page any merchant can reach. A sidebar shell (`src/app/admin/layout.tsx`) rather than the single-card/top-nav pattern everywhere else, since this section has more than one destination.

| Route | File | Purpose |
|---|---|---|
| `/admin/login` | `src/app/admin/login/page.tsx` | Admin login — a different form posting to a different backend auth system entirely |
| `/admin` | `src/app/admin/page.tsx` | Overview — stat cards (merchant counts, today's payments, blocked addresses, open cash-outs, reconciler staleness) and a 7-day volume chart, all backed by real `GET /admin/stats` aggregates, plus the recent-activity feed |
| `/admin/merchants` | `src/app/admin/merchants/page.tsx` | Merchant list, suspend/reactivate |
| `/admin/payments` | `src/app/admin/payments/page.tsx` | All payments across every merchant, filterable by status, with a paid/held/disputed control per row |
| `/admin/compliance` | `src/app/admin/compliance/page.tsx` | The address blocklist — block/unblock, with the SEP-7/QR coverage gap stated on the page itself, not just in a README |
| `/admin/reconciler` | `src/app/admin/reconciler/page.tsx` | Cursor status + a rewind form that mirrors the backend's own backward-only guard client-side, so a forward jump is caught before the request round-trips. A `window.confirm` gates every submit — this is a rare, deliberately manual operation, not a routine control, and the UI doesn't pretend otherwise |
| `/admin/withdrawals` | `src/app/admin/withdrawals/page.tsx` | Cash-out visibility only — a manual refresh re-polls the anchor for anything not yet finished; there's no admin action here beyond looking, because Konfirm has no authority over the anchor's own transaction state |
| `/admin/users` | `src/app/admin/users/page.tsx` | Every payer address with payment count and volume across all statuses |
| `/admin/wallets` | `src/app/admin/wallets/page.tsx` | Every address in the system with its roles (merchant, payer, blocked) |
| `/admin/pay-links` | `src/app/admin/pay-links/page.tsx` | Payment links across every merchant |
| `/admin/referrals` | `src/app/admin/referrals/page.tsx` | Referral attributions and reward status |
| `/admin/fees-owed` | `src/app/admin/fees-owed/page.tsx` | Per-merchant fee balances outstanding — amounts owed across all asset types |
| `/admin/merchant-preview` | `src/app/admin/merchant-preview/page.tsx` | Admin-only impersonation view — renders the merchant dashboard as a specific merchant would see it, reached via a short-lived preview token issued by the Merchants page |
| `/admin/fee-revenue` | `src/app/admin/fee-revenue/page.tsx` | Fee revenue totals and daily series from confirmed payments |
| `/admin/exchange-rate` | `src/app/admin/exchange-rate/page.tsx` | Live XLM and EURC rates, and the rates applied to payments |
| `/admin/treasury` | `src/app/admin/treasury/page.tsx` | Treasury contract state plus propose/approve/execute of multisig settlements (moves funds) |
| `/admin/blockchain` | `src/app/admin/blockchain/page.tsx` | Deployed contract addresses and live status |
| `/admin/facilitator` | `src/app/admin/facilitator/page.tsx` | Facilitator spend against the daily cap, halt status, and resume |
| `/admin/x402-settlements` | `src/app/admin/x402-settlements/page.tsx` | x402 single-shot settlements |
| `/admin/bazaar` | `src/app/admin/bazaar/page.tsx` | Review x402 Bazaar submissions: approve or reject |
| `/admin/notifications` | `src/app/admin/notifications/page.tsx` | Events derived from existing rows: disputes, stuck withdrawals, blocks |

Every admin page is guarded by the shared `admin/layout.tsx` — the first nested layout in this app, since this is the first section where the auth-check-on-mount + nav pattern is genuinely shared across more than one page instead of duplicated inline like everywhere else today. The Overview chart is a small hand-rolled SVG area chart, not a charting library — this app has no charting dependency, and one 7-point series doesn't need one.

## Tech stack

- **Next.js 16** (App Router, Turbopack), **React 19**, TypeScript
- No CSS framework — a single hand-written token stylesheet (`src/app/globals.css`), consolidated from what used to be a per-page inline `<style>` block
- Real npm dependencies for everything that used to be loaded some other way: `@stellar/freighter-api` (was an `esm.sh` CDN import) and `qrcode-generator` (was a vendored static file) — same upstream libraries, now installed like any other dependency instead of trusted to a CDN or hand-copied into the repo

This is a rewrite of what was originally a plain-HTML `public/` directory served directly by `konfirm-backend`. That version is gone — this app is now the only place the frontend lives.

## Backend-for-frontend (BFF) proxy

The browser never talks to the NestJS API directly. `next.config.mjs` rewrites everything under `/api/backend/*` to the real backend (`BACKEND_URL`, default `http://localhost:4001`), server-to-server, forwarding the full request — including the session cookie — and relaying the full response, including any `Set-Cookie`, untouched.

This keeps auth same-origin from the browser's point of view: no CORS, no `SameSite=None`, no HTTPS-in-dev requirement. `src/lib/api.ts` exports `API_BASE = "/api/backend"`, which every page's `fetch` calls use.

## Running it locally

```bash
npm ci
BACKEND_URL=http://localhost:4001 npm run dev
```

Requires [konfirm-backend](https://github.com/Konfirm-xyz/konfirm-backend) running separately. Paying a link needs a Stellar wallet: on a phone, any SEP-7 wallet (the checkout's "Pay with wallet" button / QR); on desktop, the QR or [Freighter](https://www.freighter.app/) set to Testnet.

| Variable | Required | Notes |
|---|---|---|
| `BACKEND_URL` | No | Defaults to `http://localhost:4001`. Server-side only (rewrite + metadata fetches) |
| `NEXT_PUBLIC_BASE_URL` | No | Metadata / Open Graph base URL. Resolution order: this → `VERCEL_URL` → `http://localhost:3000` (non-production) → `https://konfirm.xyz` |
| `NEXT_PUBLIC_STELLAR_NETWORK` | No | `testnet` (default) or `public`. Pins the network passphrase signing flows accept and the explorer links |
| `NEXT_PUBLIC_FEE_ACCOUNT` | For fee settlement | Platform fee account (G…). Fee-settlement transactions paying anywhere else are refused before signing |
| `NEXT_PUBLIC_ERROR_REPORT_ENDPOINT` | No | Where client crash reports are POSTed. Unset = reporting is a no-op |

## Tests

- `npm test` — vitest unit/component tests.
- `npm run test:e2e` — Playwright, desktop Chrome plus iPhone 13 and Pixel 7 profiles. The mobile flow spec mocks the backend with route interception, so it needs no running backend.

## Deployment

[Vercel](https://vercel.com). Set `BACKEND_URL` to the deployed backend's public URL — without it every `/api/backend/*` call fails in production. See `.env.example`.

## Known limitations

- **Testnet only.**
- Freighter's signature prompt and the anchor's interactive popup are real third-party UI that the e2e suite does not drive; those stay manually tested.

## License

[MIT](LICENSE)
