// The Stellar network this build talks to, pinned at build time.
// The backend is never the only source of truth for which network a
// signature is for: signing flows compare against this value.
//
// NEXT_PUBLIC_STELLAR_NETWORK: "testnet" (default) or "public".
export type StellarNetwork = "testnet" | "public";

const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
const PUBLIC_PASSPHRASE = "Public Global Stellar Network ; September 2015";

export function resolveNetwork(raw: string | undefined): StellarNetwork {
  return raw?.trim().toLowerCase() === "public" ? "public" : "testnet";
}

export const STELLAR_NETWORK: StellarNetwork = resolveNetwork(process.env.NEXT_PUBLIC_STELLAR_NETWORK);

export const NETWORK_PASSPHRASE = STELLAR_NETWORK === "public" ? PUBLIC_PASSPHRASE : TESTNET_PASSPHRASE;
