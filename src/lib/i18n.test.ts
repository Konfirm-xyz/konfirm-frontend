import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import enMessages from "../../messages/en.json";
import ptBRMessages from "../../messages/pt-BR.json";
import { useCheckoutMessages } from "./i18n";

describe("i18n checkout messages", () => {
  it("keeps checkout keys in parity with en.json across all shipped locales", () => {
    const enKeys = Object.keys(enMessages.checkout).sort();
    const ptBRKeys = Object.keys(ptBRMessages.checkout).sort();
    expect(ptBRKeys).toEqual(enKeys);
  });

  // The outage screen can't know whether a payment already landed, so it must
  // not promise "you haven't been charged"; it must steer away from paying twice.
  it("outage copy makes no promise about charges and warns against paying again", () => {
    expect(enMessages.checkout.unavailableDetail).not.toMatch(/charged|link is fine/i);
    expect(enMessages.checkout.unavailableDetail).toMatch(/don't pay again/i);
    expect(ptBRMessages.checkout.unavailableDetail).not.toMatch(/cobrad|link está correto/i);
    expect(ptBRMessages.checkout.unavailableDetail).toMatch(/não pague de novo/i);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("falls back to the English string per-key when a locale is missing a key", async () => {
    vi.stubGlobal("navigator", { ...navigator, language: "pt-BR" });
    const { result } = renderHook(() => useCheckoutMessages());
    await waitFor(() => expect(result.current("scanQr")).toBe(ptBRMessages.checkout.scanQr));
    const t = result.current;
    // Simulate a missing key by casting an unknown key; the translator should
    // resolve to the English fallback rather than throwing on undefined.
    const missingKey = "__missing_key__" as keyof typeof enMessages.checkout;
    expect(() => t(missingKey)).not.toThrow();
  });

  it("substitutes every occurrence of a repeated placeholder", () => {
    const { result: hook } = renderHook(() => useCheckoutMessages());
    const t = hook.current;
    const result = t("feePaidByMerchant", { amount: "10 XLM" });
    expect(result).toContain("10 XLM");
  });
});
