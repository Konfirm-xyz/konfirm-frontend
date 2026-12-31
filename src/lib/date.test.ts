import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatDateTime, formatUtcDay } from "./date";
import { formatUtcTimestamp } from "./format";

const ISO = "2026-12-30T14:05:00Z";

describe("formatDateTime", () => {
  it("prints an unambiguous date, 24h time and the zone", () => {
    expect(formatDateTime(ISO, "en-GB", "UTC")).toBe("30 Dec 2026, 14:05 UTC");
    expect(formatDateTime(ISO, "en", "UTC")).toBe("Dec 30, 2026, 14:05 UTC");
  });

  it("names the zone it converted to", () => {
    expect(formatDateTime(ISO, "en", "America/New_York")).toBe("Dec 30, 2026, 09:05 EST");
  });

  it("names a zone when using the viewer's own", () => {
    expect(formatDateTime(ISO)).toMatch(/^Dec \d{1,2}, 2026, \d\d:\d\d \S+/);
  });

  it("returns unparseable input unchanged", () => {
    expect(formatDateTime("nope")).toBe("nope");
    expect(formatUtcDay("nope")).toBe("nope");
  });

  it("is what admin timestamps and days use", () => {
    expect(formatUtcTimestamp(ISO)).toBe("Dec 30, 2026, 14:05 UTC");
    expect(formatUtcDay("2026-12-30")).toBe("Dec 30, 2026 UTC");
  });

  it("no page formats a Date with a bare locale string", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(e.name) && !e.name.includes(".test.")) {
          // Number#toLocaleString is fine; only Date formatting is banned.
          if (/(new Date\([^)]*\)|\bdate)\.toLocale\w*\(|toLocale(Date|Time)String\(\)/.test(readFileSync(full, "utf8"))) {
            offenders.push(full);
          }
        }
      }
    };
    walk(path.join(__dirname, ".."));
    // (The admin chart passes options for its "Dec 30" axis labels.)
    expect(offenders).toEqual([]);
  });
});
