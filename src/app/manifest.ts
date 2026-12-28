import type { MetadataRoute } from "next";

// Installable PWA ("Add to Home Screen"). No service worker: nothing here is
// cached offline, so payment and authenticated pages are always fetched fresh.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Konfirm — payment links on Stellar",
    short_name: "Konfirm",
    description: "Create a payment link, share it, and see it Konfirmed.",
    id: "/activity",
    start_url: "/activity",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    // Matches viewport.themeColor in layout.tsx (dark app surface).
    background_color: "#0a0908",
    theme_color: "#0a0908",
    categories: ["finance", "business"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "New payment link", short_name: "New link", url: "/new" }],
  };
}
