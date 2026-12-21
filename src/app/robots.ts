import type { MetadataRoute } from "next";
import { resolveMetadataBase } from "@/lib/base-url";

export default function robots(): MetadataRoute.Robots {
  const base = resolveMetadataBase();
  return {
    rules: {
      userAgent: "*",
      disallow: [
        "/admin",
        "/api",
        "/pay",
        "/activity",
        "/new",
        "/cashout",
        "/links",
        "/referrals",
      ],
    },
    sitemap: new URL("/sitemap.xml", base).toString(),
  };
}
