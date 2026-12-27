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
import { toStroops, verifySettlementXdr, type OwedTotal } from "./fee-settlement-verify";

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

const PINS = { source: MERCHANT.publicKey(), feeAccount: FEE_ACCOUNT.publicKey(), networkPassphrase: PASSPHRASE };

function owed(code: string, issuer: string | null, amount: string, payments = 1): OwedTotal {
  return { asset_code: code, asset_issuer: issuer, amount, payments };
}

const MISMATCH = /doesn't match the fees shown/;
const UNEXPECTED_OP = /unexpected operation/;

describe("verifySettlementXdr", () => {
  it("accepts a single-asset settlement matching the owed total", () => {
    const xdr = buildXdr([payment(USDC, "12.5")]);
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5000000", 3)])).not.toThrow();
  });

  it("accepts a multi-asset (USDC + EURC) settlement matching every owed total", () => {
    const xdr = buildXdr([payment(USDC, "4.25"), payment(EURC, "1.0000001")]);
    const totals = [owed("USDC", USDC_ISSUER, "4.25"), owed("EURC", EURC_ISSUER, "1.0000001")];
    expect(() => verifySettlementXdr(xdr, PINS, totals)).not.toThrow();
  });

  it("accepts the same asset split across several payment ops when they sum to the total", () => {
    const xdr = buildXdr([payment(USDC, "2"), payment(USDC, "3")]);
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "5")])).not.toThrow();
  });

  it("rejects an extra non-payment operation alongside valid payments", () => {
    const xdr = buildXdr([
      payment(USDC, "12.5"),
      Operation.setOptions({ signer: { ed25519PublicKey: FEE_ACCOUNT.publicKey(), weight: 255 } }),
    ]);
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(UNEXPECTED_OP);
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
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(UNEXPECTED_OP);
  });

  it("rejects a payment whose amount is above the owed total", () => {
    const xdr = buildXdr([payment(USDC, "125")]);
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("rejects a payment whose amount is below the owed total", () => {
    const xdr = buildXdr([payment(USDC, "12.4")]);
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("rejects a payment in the right asset code from the wrong issuer", () => {
    const xdr = buildXdr([payment(new Asset("USDC", IMPOSTOR_ISSUER), "12.5")]);
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("rejects a settlement missing one of the owed assets", () => {
    const xdr = buildXdr([payment(USDC, "4.25")]);
    const totals = [owed("USDC", USDC_ISSUER, "4.25"), owed("EURC", EURC_ISSUER, "1")];
    expect(() => verifySettlementXdr(xdr, PINS, totals)).toThrow(MISMATCH);
  });

  it("rejects a settlement carrying an asset that isn't owed", () => {
    const xdr = buildXdr([payment(USDC, "4.25"), payment(EURC, "1")]);
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "4.25")])).toThrow(MISMATCH);
  });

  it("rejects a native XLM payment when only an issued asset is owed", () => {
    const xdr = buildXdr([payment(Asset.native(), "12.5")]);
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("rejects a fee-bump envelope even when its inner transaction would match", () => {
    const inner = buildTx([payment(USDC, "12.5")]);
    inner.sign(MERCHANT);
    const bump = TransactionBuilder.buildFeeBumpTransaction(FEE_ACCOUNT, "200", inner, PASSPHRASE);
    expect(() =>
      verifySettlementXdr(bump.toXDR(), PINS, [owed("USDC", USDC_ISSUER, "12.5")]),
    ).toThrow(/isn't a plain transaction/);
  });

  it("rejects a transaction with no operations", () => {
    // TransactionBuilder.build() refuses zero ops, so strip them from the
    // envelope directly — a hostile backend isn't bound by the builder.
    const envelope = buildTx([payment(USDC, "12.5")]).toEnvelope();
    envelope.v1().tx().operations([]);
    const xdr = envelope.toXDR("base64");
    expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(MISMATCH);
  });

  it("throws (fails closed) on XDR that doesn't decode", () => {
    expect(() => verifySettlementXdr("not-xdr", PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow();
  });

  describe("pins destination, source, network and exact amounts", () => {
    const ATTACKER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();

    it("rejects a payment to any address other than the pinned fee account", () => {
      const xdr = buildXdr([Operation.payment({ destination: ATTACKER, asset: USDC, amount: "12.5" })]);
      expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(/destination/);
    });

    it("rejects a split where one leg goes elsewhere even though totals match", () => {
      const xdr = buildXdr([
        payment(USDC, "0.2"),
        Operation.payment({ destination: ATTACKER, asset: USDC, amount: "0.1" }),
      ]);
      expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "0.3")])).toThrow(/destination/);
    });

    it("rejects a transaction whose source isn't the merchant's own account", () => {
      const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 8)).publicKey();
      const tx = new TransactionBuilder(new Account(other, "100"), { fee: "100", networkPassphrase: PASSPHRASE })
        .setTimeout(300)
        .addOperation(payment(USDC, "12.5"))
        .build();
      expect(() => verifySettlementXdr(tx.toXDR(), PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(/account/);
    });

    it("rejects an operation sourced from a different account", () => {
      const other = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 8)).publicKey();
      const xdr = buildXdr([
        Operation.payment({ destination: FEE_ACCOUNT.publicKey(), asset: USDC, amount: "12.5", source: other }),
      ]);
      expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(/account/);
    });

    it("accepts an operation whose explicit source is the merchant", () => {
      const xdr = buildXdr([
        Operation.payment({ destination: FEE_ACCOUNT.publicKey(), asset: USDC, amount: "12.5", source: MERCHANT.publicKey() }),
      ]);
      expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")])).not.toThrow();
    });

    it("rejects a backend-supplied passphrase that differs from the build's network", () => {
      const xdr = buildXdr([payment(USDC, "12.5")]);
      expect(() =>
        verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.5")], {
          backendPassphrase: Networks.PUBLIC,
        }),
      ).toThrow(/network/);
    });

    it("fails closed when no fee account is configured", () => {
      const xdr = buildXdr([payment(USDC, "12.5")]);
      expect(() => verifySettlementXdr(xdr, { ...PINS, feeAccount: "" }, [owed("USDC", USDC_ISSUER, "12.5")])).toThrow(
        /configured/,
      );
    });

    it("compares amounts exactly (no float tolerance): 0.1 + 0.2 vs 0.3 passes, off-by-one stroop fails", () => {
      const ok = buildXdr([payment(USDC, "0.1"), payment(USDC, "0.2")]);
      expect(() => verifySettlementXdr(ok, PINS, [owed("USDC", USDC_ISSUER, "0.3")])).not.toThrow();
      const off = buildXdr([payment(USDC, "0.3000001")]);
      expect(() => verifySettlementXdr(off, PINS, [owed("USDC", USDC_ISSUER, "0.3")])).toThrow(MISMATCH);
    });

    it("rejects malformed owed amounts instead of coercing them", () => {
      const xdr = buildXdr([payment(USDC, "12.5")]);
      expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "1e1")])).toThrow();
      expect(() => verifySettlementXdr(xdr, PINS, [owed("USDC", USDC_ISSUER, "12.50000001")])).toThrow();
    });
  });

  describe("toStroops", () => {
    it.each([
      ["12.5", 125000000n],
      ["0.0000001", 1n],
      ["1", 10000000n],
      ["922337203685.4775807", 9223372036854775807n],
    ])("%s -> %s", (input, expected) => expect(toStroops(input)).toBe(expected));
    it.each(["", "-1", "1.", ".5", "1e5", "1.00000001", "abc", " 1"])("rejects %j", (input) => {
      expect(() => toStroops(input)).toThrow();
    });
  });
});
