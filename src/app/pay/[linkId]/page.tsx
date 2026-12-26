import type { Metadata } from "next";
import { BACKEND_URL } from "@/lib/backend-url";
import { formatAmount } from "@/lib/format";
import CheckoutClient from "./checkout-client";

interface LinkPublic {
  merchant_name: string;
  description: string | null;
  amount_usdc: string;
  currency: string;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ linkId: string }>;
}): Promise<Metadata> {
  const { linkId } = await params;
  const url = `https://konfirm.xyz/pay/${linkId}`;

  try {
    const res = await fetch(
      `${BACKEND_URL}/links/${encodeURIComponent(linkId)}/public`,
      { next: { revalidate: 60 } },
      `${API_BASE}/links/${encodeURIComponent(linkId)}/public`,
      {
        next: { revalidate: 60 },
      },
    );
    if (!res.ok) {
      return {
        title: { absolute: "Pay via Konfirm" },
        description: "A non-custodial payment on Stellar.",
      };
    }
    const data = (await res.json()) as LinkPublic;
    const amountStr = formatAmount(data.amount_usdc, data.currency);
    const title = `Pay ${amountStr} to ${data.merchant_name} · Konfirm`;
    const description = data.description
      ? `${data.description} — Pay ${amountStr} via Stellar.`
      : `Pay ${amountStr} to ${data.merchant_name} on Stellar via Konfirm.`;

    return {
      title: { absolute: title },
      description,
      alternates: { canonical: url },
      openGraph: {
        title,
        description,
        url,
        type: "website",
        images: [
          {
            url: "/og-pay.png",
            width: 1200,
            height: 630,
            alt: `Pay ${amountStr} to ${data.merchant_name} with Konfirm`,
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: ["/og-pay.png"],
      },
    };
  } catch {
    return {
      title: { absolute: "Pay via Konfirm" },
      description: "A non-custodial payment on Stellar.",
      openGraph: {
        title: "Pay via Konfirm",
        description: "A non-custodial payment on Stellar.",
      },
    };
  }
}

export default function CheckoutPage({
  params,
}: {
  params: Promise<{ linkId: string }>;
}) {
  return <CheckoutClient params={params} />;
}
