const DEFAULT_NETWORK = "testnet";

export type ExplorerKind = "contract" | "account" | "tx";

function normalizeNetwork(network?: string | null): string {
  return network && network.trim() ? network.trim() : DEFAULT_NETWORK;
}

export function explorerUrl(
  id: string,
  network?: string | null,
  kind: ExplorerKind = "contract",
): string {
  const net = normalizeNetwork(network);
  return `https://stellar.expert/explorer/${net}/${kind}/${encodeURIComponent(id)}`;
}

export function explorerContractUrl(id: string, network?: string | null): string {
  return explorerUrl(id, network, "contract");
}

export function explorerAccountUrl(address: string, network?: string | null): string {
  return explorerUrl(address, network, "account");
}

export function explorerTxUrl(hash: string, network?: string | null): string {
  return explorerUrl(hash, network, "tx");
}
