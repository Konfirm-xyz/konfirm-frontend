import { describe, expect, it } from "vitest";
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  xdr as StellarXdr,
} from "@stellar/stellar-sdk";
import { verifySettlementXdr, type OwedTotal } from "./fee-settlement-verify";

const PASSPHRASE = Networks.TESTNET;

// Fixed keys so failures are reproducible. MERCHANT is the transaction source,
// FEE_ACCOUNT the destination; kept as named constants so a destination/source
// check can be asserted here later without reshaping the helpers.
const MERCHANT = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1));
const FEE_ACCOUNT = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
const USDC_ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey();
const EURC_ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 4)).publicKey();
const IMPOSTOR_ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 5)).publicKey();

const USDC = new Asset("USDC", USDC_ISSUER);
const EURC = new Asset("EURC", EURC_ISSUER);

function payment(asset: Asset, amount: string): StellarXdr.Operation {
  return Operation.payment({ destination: FEE_ACCOUNT.publicKey(), asset, amount });
}

function buildTx(ops: StellarXdr.Operation[]) {
  const builder = new TransactionBuilder(new Account(MERCHANT.publicKey(), "100"), {
    fee: "100",
    networkPassphrase: PASSPHRASE,
  }).setTimeout(300);
  for (const op of ops) builder.addOperation(op);
  return builder.build();
}

function buildXdr(ops: StellarXdr.Operation[]): string {
  return buildTx(ops).toXDR();
}

function owed(code: string, issuer: string | null, amount: string, payments = 1): OwedTotal {
  return { asset_code: code, asset_issuer: issuer, amount, payments };
}

const MISMATCH = /doesn't match the fees shown/;
const UNEXPECTED_OP = /unexpected operation/;

describe("verifySettlementXdr", () => {
  it("accepts a single-asset settlement matching the owed total", () => {
    const xdr = buildXdr([payment(USDC, "12.5")]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5000000", 3)])).not.toThrow();
  });

  it("accepts a multi-asset (USDC + EURC) settlement matching every owed total", () => {
    const xdr = buildXdr([payment(USDC, "4.25"), payment(EURC, "1.0000001")]);
    const totals = [owed("USDC", USDC_ISSUER, "4.25"), owed("EURC", EURC_ISSUER, "1.0000001")];
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, totals)).not.toThrow();
  });

  it("accepts the same asset split across several payment ops when they sum to the total", () => {
    const xdr = buildXdr([payment(USDC, "2"), payment(USDC, "3")]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "5")])).not.toThrow();
  });

  it("rejects an extra non-payment operation alongside valid payments", () => {
    const xdr = buildXdr([
      payment(USDC, "12.5"),
      Operation.setOptions({ signer: { ed25519PublicKey: FEE_ACCOUNT.publicKey(), weight: 255 } }),
    ]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(UNEXPECTED_OP);
  });

  it("rejects a payment-like non-payment op (path payment) even for the right asset and amount", () => {
    const xdr = buildXdr([
      Operation.pathPaymentStrictReceive({
        sendAsset: USDC,
        sendMax: "12.5",
        destination: FEE_ACCOUNT.publicKey(),
        destAsset: USDC,
        destAmount: "12.5",
      }),
    ]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(UNEXPECTED_OP);
  });

  it("rejects a payment whose amount is above the owed total", () => {
    const xdr = buildXdr([payment(USDC, "125")]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("rejects a payment whose amount is below the owed total", () => {
    const xdr = buildXdr([payment(USDC, "12.4")]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("rejects a payment in the right asset code from the wrong issuer", () => {
    const xdr = buildXdr([payment(new Asset("USDC", IMPOSTOR_ISSUER), "12.5")]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("rejects a settlement missing one of the owed assets", () => {
    const xdr = buildXdr([payment(USDC, "4.25")]);
    const totals = [owed("USDC", USDC_ISSUER, "4.25"), owed("EURC", EURC_ISSUER, "1")];
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, totals)).toThrow(MISMATCH);
  });

  it("rejects a settlement carrying an asset that isn't owed", () => {
    const xdr = buildXdr([payment(USDC, "4.25"), payment(EURC, "1")]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "4.25")])).toThrow(MISMATCH);
  });

  it("rejects a native XLM payment when only an issued asset is owed", () => {
    const xdr = buildXdr([payment(Asset.native(), "12.5")]);
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("rejects a fee-bump envelope even when its inner transaction would match", () => {
    const inner = buildTx([payment(USDC, "12.5")]);
    inner.sign(MERCHANT);
    const bump = TransactionBuilder.buildFeeBumpTransaction(FEE_ACCOUNT, "200", inner, PASSPHRASE);
    expect(() =>
      verifySettlementXdr(bump.toXDR(), PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")]),
    ).toThrow(/isn't a plain transaction/);
  });

  it("rejects a transaction with no operations", () => {
    // TransactionBuilder.build() refuses zero ops, so strip them from the
    // envelope directly — a hostile backend isn't bound by the builder.
    const envelope = buildTx([payment(USDC, "12.5")]).toEnvelope();
    envelope.v1().tx().operations([]);
    const xdr = envelope.toXDR("base64");
    expect(() => verifySettlementXdr(xdr, PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("throws (fails closed) on XDR that doesn't decode", () => {
    expect(() => verifySettlementXdr("not-xdr", PASSPHRASE, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow();
  });
});
