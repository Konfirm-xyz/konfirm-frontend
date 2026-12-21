import type { MetadataRoute } from "next";
import { resolveMetadataBase } from "@/lib/base-url";

// Only genuinely public, indexable pages. Authenticated merchant routes and
// /pay/* are intentionally excluded.
const PUBLIC_PATHS = ["/", "/docs", "/referral-promo", "/signup", "/login"];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = resolveMetadataBase();
  return PUBLIC_PATHS.map((path) => ({
    url: new URL(path, base).toString(),
  }));
}
