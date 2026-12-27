import { describe, expect, it } from "vitest";
import {
  explorerAccountUrl,
  explorerContractUrl,
  explorerTxUrl,
  explorerUrl,
} from "./stellar-explorer";

describe("stellar-explorer", () => {
  it("builds contract URLs", () => {
    expect(explorerContractUrl("CABC123", "testnet")).toBe(
      "https://stellar.expert/explorer/testnet/contract/CABC123",
    );
  });

  it("builds account URLs", () => {
    expect(explorerAccountUrl("GABC123", "public")).toBe(
      "https://stellar.expert/explorer/public/account/GABC123",
    );
  });

  it("builds tx URLs", () => {
    expect(explorerTxUrl("deadbeef", "testnet")).toBe(
      "https://stellar.expert/explorer/testnet/tx/deadbeef",
    );
  });

  it("defaults to the build's pinned network (testnet unless NEXT_PUBLIC_STELLAR_NETWORK=public)", () => {
    expect(explorerContractUrl("CABC123")).toBe(
      "https://stellar.expert/explorer/testnet/contract/CABC123",
    );
    expect(explorerAccountUrl("GABC123", null)).toBe(
      "https://stellar.expert/explorer/testnet/account/GABC123",
    );
  });

  it("URL-encodes ids and addresses", () => {
    expect(explorerUrl("a/b c", "testnet", "account")).toBe(
      "https://stellar.expert/explorer/testnet/account/a%2Fb%20c",
    );
  });
});
