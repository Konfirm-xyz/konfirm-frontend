import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import RootLayout from "./layout";

// next/font is compiled by Next, not by Vite: stand in for the two loaders and
// check the options we pass and that the variables reach <html>.
const { loaders } = vi.hoisted(() => {
  const loader = () => vi.fn((opts: { variable: string }) => ({ variable: `cls${opts.variable}` }));
  return { loaders: { Wix_Madefor_Display: loader(), Wix_Madefor_Text: loader() } };
});
vi.mock("next/font/google", () => loaders);
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }));

const css = (file: string) => readFileSync(path.join(__dirname, file), "utf8");

describe("brand fonts", () => {
  it("puts both font variables on <html>", () => {
    const html = renderToStaticMarkup(<RootLayout params={Promise.resolve({})}>x</RootLayout>);
    expect(html).toContain('class="cls--font-wix-display cls--font-wix-text"');
  });

  it("loads both fonts with swap and a system fallback", () => {
    for (const load of Object.values(loaders)) {
      expect(load).toHaveBeenCalledWith(
        expect.objectContaining({ display: "swap", fallback: expect.arrayContaining(["system-ui"]) }),
      );
    }
  });

  it("uses the variables in the stylesheets, keeping system fallbacks", () => {
    expect(css("tokens.css")).toMatch(/--font-display: var\(--font-wix-display[^;]*system-ui/);
    expect(css("tokens.css")).toMatch(/--font-body: var\(--font-wix-text[^;]*system-ui/);
    expect(css("globals.css")).toMatch(/body \{[^}]*font-family: var\(--font-body\);/);
    expect(css("globals.css")).toMatch(/h1,\s*h2,\s*h3 \{\s*font-family: var\(--font-display\);/);
  });
});
