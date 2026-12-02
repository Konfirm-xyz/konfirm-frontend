// Single source of truth for building stellar.expert explorer links.
//
// Both the Blockchain and Treasury admin pages used to hardcode the
// "testnet" segment of this URL, which meant every explorer link would
// silently point at the wrong network's explorer once the backend is
// pointed at mainnet. Callers should pass the network reported by the
// backend (e.g. `BlockchainStatus.network`) wherever it's available.
const DEFAULT_NETWORK = "testnet";

export function explorerUrl(id: string, network?: string | null): string {
  const net = network || DEFAULT_NETWORK;
  return `https://stellar.expert/explorer/${net}/contract/${encodeURIComponent(id)}`;
}

// For a signer/account address, not a contract — admin/treasury/page.tsx
// used to call explorerUrl(id, "account", network), a 3rd arg this
// function never had, which silently discarded the real network and
// built a broken /contract/account/<id> URL. Use this instead.
export function explorerAccountUrl(id: string, network?: string | null): string {
  const net = network || DEFAULT_NETWORK;
  return `https://stellar.expert/explorer/${net}/account/${encodeURIComponent(id)}`;
}

export function explorerTxUrl(hash: string, network?: string | null): string {
  const net = network || DEFAULT_NETWORK;
  return `https://stellar.expert/explorer/${net}/tx/${encodeURIComponent(hash)}`;
}
