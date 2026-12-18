import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

// Regression check for the BFF proxy (see next.config.mjs and src/lib/api.ts).
// Session auth depends on the external rewrite under /api/backend/* relaying
// every Set-Cookie header unmangled. A Next upgrade or a move to a fetch()-based
// Route Handler can coalesce them into one comma-joined string, which would log
// every user out. This spec runs against a real Next server, so it needs a stub
// backend listening on the same port as BACKEND_URL (the port the dev server
// proxies to).

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:4001";

const SESSION_COOKIE =
  "konfirm_session=sess-123; Path=/; HttpOnly; Secure; SameSite=Lax";
const REFRESH_COOKIE =
  "konfirm_refresh=refr-456; Path=/api; HttpOnly; Secure; SameSite=Strict; Expires=Wed, 21 Oct 2026 07:28:00 GMT";

test.describe("cookie fidelity through /api/backend", () => {
  let backend: Server;

  test.beforeAll(async () => {
    backend = createServer((req, res) => {
      if (req.url === "/cookie-test") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": [SESSION_COOKIE, REFRESH_COOKIE],
        });
        res.end("{}");
        return;
      }
      res.writeHead(404).end();
    });

    const port = Number(new URL(BACKEND_URL).port || 4001);
    await new Promise<void>((resolve, reject) => {
      backend.once("error", reject);
      backend.listen(port, () => resolve());
    });
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => backend.close(() => resolve()));
  });

  test("relays both Set-Cookie headers with all attributes intact", async ({
    request,
  }) => {
    const response = await request.get("/api/backend/cookie-test");
    expect(response.ok()).toBeTruthy();

    // headersArray() returns each Set-Cookie as its own entry, so a dropped
    // cookie, a comma-joined pair, or an `Expires` value split on its comma
    // all change this array and fail the exact comparison.
    const setCookies = response
      .headersArray()
      .filter((h) => h.name.toLowerCase() === "set-cookie")
      .map((h) => h.value);

    expect(setCookies).toEqual([SESSION_COOKIE, REFRESH_COOKIE]);
  });
});
