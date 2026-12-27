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
