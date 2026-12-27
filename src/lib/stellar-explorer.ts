import { STELLAR_NETWORK } from "./network";

// Defaults to the network this build is pinned to, so a testnet receipt never
// links to the public-network explorer (where the tx would 404).
const DEFAULT_NETWORK = STELLAR_NETWORK;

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
