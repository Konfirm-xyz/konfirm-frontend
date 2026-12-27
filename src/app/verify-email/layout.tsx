import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
  // The token arrives in the query string; never send it on as a Referer.
  referrer: "no-referrer",
};

export default function VerifyEmailLayout({ children }: { children: ReactNode }) {
  return children;
}
