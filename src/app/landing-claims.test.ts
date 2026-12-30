import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Guards the landing page (and the site-wide meta description) against
// custody/security claims that the architecture contradicts. Payment-link
// money goes payer → merchant directly, but Konfirm's treasury contract IS
// custodial (Konfirm-operated signers, pooled funds) — see
// docs/ARCHITECTURE.md, Boundaries item 5. Unmeasured absolutes ("100%") and
// undecided pricing ("0% fee") don't belong here either.
const FILES = ["page.tsx", "layout.tsx"].map((f) => path.join(__dirname, f));

const BANNED: Array<[RegExp, string]> = [
  [/\$0\b/, "'$0' held claim"],
  [/ever held/i, "'ever held by Konfirm'"],
  [/2-of-3/i, "2-of-3 multisig claim (that's Konfirm's treasury, not the merchant's)"],
  [/multisig/i, "multisig treasury claim"],
  [/non-custodial/i, "blanket 'non-custodial' claim (the treasury is custodial)"],
  [/never holds? (the|your) (key|funds|money)/i, "'never holds the key/funds'"],
  [/your (own )?treasury/i, "'your treasury' (the treasury belongs to Konfirm)"],
  [/\b100\s*%/, "unmeasured '100%' stat"],
  [/\b0\s*%\s*(merchant )?fees?/i, "0% fee claim (pricing not decided)"],
  [/no custody, ever/i, "'no custody, ever'"],
  [/\b\d+(\.\d+)?\s*(–|-|to)?\s*\d*\s*(s|sec|secs|seconds)\b/i, "a specific confirmation time"],
];

function visibleSource(file: string): string {
  // Strip comments so explanatory comments can't trip (or hide) the check.
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

describe("landing page claims", () => {
  for (const file of FILES) {
    const src = visibleSource(file);
    for (const [pattern, why] of BANNED) {
      it(`${path.basename(file)} has no ${why}`, () => {
        expect(src).not.toMatch(pattern);
      });
    }
  }

  it("the hero says plainly what Konfirm is", () => {
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(visibleSource(FILES[0]))?.[1] ?? "";
    expect(h1).toMatch(/payment links?/i);
    expect(h1).toMatch(/stellar wallet/i);
  });
});
