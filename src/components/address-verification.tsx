"use client";

import { useState } from "react";
import { apiPost } from "@/lib/api";
import { NETWORK_PASSPHRASE } from "@/lib/network";
import { reportError } from "@/lib/report-error";
import { signatureToBase64 } from "@/lib/signed-message";

// Payout-address ownership proof. The backend issues a short message naming
// this account and its payout address; the merchant signs it in the wallet
// that holds that address, and the backend checks the signature. No
// transaction, no fee, nothing leaves the account.

function short(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

class Shown extends Error {}

export default function AddressVerification({
  address,
  verified,
  onVerified,
}: {
  address: string;
  verified: boolean;
  onVerified?: () => void;
}) {
  const [done, setDone] = useState(verified);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);

  if (done) {
    return (
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="merchant-label">Payout address verified</div>
        <div className="sub mono break">{address}</div>
      </div>
    );
  }

  async function verify() {
    setBusy(true);
    setStatus(null);
    try {
      const { default: wallet } = await import("@stellar/freighter-api");
      const connected = await wallet.isConnected().catch(() => null);
      if (!connected || connected.error || !connected.isConnected) {
        throw new Shown("No wallet found. Install Freighter (Varial) in a desktop browser, then try again.");
      }

      const challenge = await apiPost<{ message: string }>("/merchants/me/address-challenge");
      if (!challenge.ok || !challenge.data?.message) {
        throw new Shown(challenge.ok ? "Couldn't start verification. Please try again." : challenge.message);
      }
      const message = challenge.data.message;

      setStatus({ text: "Approve the message in your wallet…", error: false });
      const signed = await wallet.signMessage(message, { address, networkPassphrase: NETWORK_PASSPHRASE });
      if (signed.error) {
        const declined = signed.error.code === -4 || /reject|declin|denied|cancel/i.test(signed.error.message ?? "");
        throw new Shown(declined ? "You declined the request in your wallet." : "The wallet didn't sign the message.");
      }
      if (signed.signerAddress && signed.signerAddress !== address) {
        throw new Shown(
          `The wallet's selected account isn't your payout address. Switch to ${short(address)} in the wallet and try again.`,
        );
      }
      const signature = signatureToBase64(signed.signedMessage);
      if (!signature) throw new Shown("The wallet didn't sign the message.");

      setStatus({ text: "Checking the signature…", error: false });
      const result = await apiPost("/merchants/me/address-verify", { message, signature });
      if (!result.ok) {
        // The selected account already matched, so a signature mismatch here
        // points at a wallet build that signs messages in an older format.
        if (result.status === 400 && /signature does not match/i.test(result.message)) {
          throw new Shown("Your wallet's signature wasn't accepted. Update Freighter (Varial) to the latest version and try again.");
        }
        throw new Shown(result.message);
      }

      setDone(true);
      onVerified?.();
    } catch (err) {
      if (!(err instanceof Shown)) reportError(err, { tags: { area: "address-verification", action: "verify" } });
      setStatus({
        text: err instanceof Shown ? err.message : "Something went wrong verifying your address. Please try again.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="merchant-label">Payout address not verified</div>
      <div className="sub" style={{ marginBottom: 8 }}>
        Sign a short message with the wallet for <span className="mono">{short(address)}</span> to prove it&apos;s yours.
        No transaction, no fee.
      </div>
      <button type="button" className="primary" disabled={busy} onClick={verify}>
        Verify with wallet
      </button>
      <div className="sub" style={{ marginTop: 8 }}>
        Verification currently needs a desktop browser wallet: Freighter (Varial).
      </div>
      {status && (
        <div role="status" className={`status${status.error ? " error" : ""}`}>{status.text}</div>
      )}
    </div>
  );
}
