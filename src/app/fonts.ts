import { Wix_Madefor_Display, Wix_Madefor_Text } from "next/font/google";

// Brand fonts named in tokens.css. next/font downloads them at build time and
// serves them from our own origin, so browsers never call Google. Both are
// variable fonts (400–800), so no weight list. `adjustFontFallback` (on by
// default) sizes the system fallback to match, which limits layout shift.
export const fontDisplay = Wix_Madefor_Display({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-wix-display",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});

export const fontText = Wix_Madefor_Text({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-wix-text",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
