import type { Metadata, Viewport } from "next";
import "./globals.css";
import { fontDisplay, fontText } from "./fonts";
import RouteAnnouncer from "./RouteAnnouncer";
import ThemeToggle from "./ThemeToggle";
import SessionExpiryListener from "@/components/session-expiry-listener";
import { resolveMetadataBase } from "@/lib/base-url";

// Runs before paint so an explicit saved preference applies immediately --
// without this, the page would render in the system-preference theme for
// one frame, then flash to the user's actual saved choice.
const THEME_INIT_SCRIPT = `
try {
  var t = localStorage.getItem("konfirm_theme");
  if (t === "light" || t === "dark") {
    document.documentElement.setAttribute("data-theme", t);
  }
} catch (e) {}
`;

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    template: "%s · Konfirm",
    default: "Konfirm",
  },
  description: "Payment links on Stellar: your customer pays from their wallet, confirmed on-chain.",
  applicationName: "Konfirm",
  appleWebApp: {
    capable: true,
    title: "Konfirm",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: { telephone: false },
};

// Matches --ink in globals.css so mobile browser chrome blends with the
// app's dark surface instead of defaulting to light.
export const viewport: Viewport = {
  themeColor: "#0a0908",
  width: "device-width",
  initialScale: 1,
  // Lets content use the notch area in standalone mode; padding uses safe-area insets.
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fontDisplay.variable} ${fontText.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <RouteAnnouncer />
        <SessionExpiryListener />
        <main>{children}</main>
        <ThemeToggle />
      </body>
    </html>
  );
}