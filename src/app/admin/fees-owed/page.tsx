"use client";

import { useEffect, useState } from "react";
import { formatAmount } from "@/lib/format";

type FeeRecord = {
  id: string;
  merchant: string;
  amount: string;
  currency: string;
  status: string;
};

export default function FeesOwedPage() {
  const [fees, setFees] = useState<FeeRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/admin/fees-owed")
      .then((res) => res.json())
      .then((data) => setFees(data.fees ?? []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-6">
      <h1 className="text-2xl font-semibold">Fees Owed</h1>
      {loading ? (
        <p className="mt-4 text-sm text-gray-500">Loading…</p>
      ) : fees.length === 0 ? (
        <p className="mt-4 text-sm text-gray-500">No fees owed.</p>
      ) : (
        <table className="mt-4 w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">Merchant</th>
              <th className="py-2">Amount</th>
              <th className="py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {fees.map((fee) => (
              <tr key={fee.id} className="border-b">
                <td className="py-2">{fee.merchant}</td>
                <td className="py-2">{formatAmount(fee.amount, fee.currency)}</td>
                <td className="py-2">{fee.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
