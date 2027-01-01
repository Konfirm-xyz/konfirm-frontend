// Freighter's signMessage returns the 64-byte ed25519 signature in different
// shapes depending on the extension version: a base64 string (newer), a hex
// string, a Buffer / Uint8Array, or a Buffer serialised across the extension
// boundary as { type: "Buffer", data: number[] }. The backend takes base64.
// Returns null for anything that is not a 64-byte signature.
export function signatureToBase64(value: unknown): string | null {
  let bytes: Uint8Array | null = null;
  if (typeof value === "string") {
    const s = value.trim();
    if (/^[0-9a-fA-F]{128}$/.test(s)) {
      bytes = Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16)));
    } else if (/^[A-Za-z0-9+/]+={0,2}$/.test(s)) {
      try {
        bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      } catch {
        return null;
      }
    }
  } else if (ArrayBuffer.isView(value)) {
    // isView rather than instanceof: a Buffer from another realm (extension
    // bridge, test environment) fails instanceof Uint8Array.
    bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  } else if (
    value && typeof value === "object" &&
    (value as { type?: unknown }).type === "Buffer" &&
    Array.isArray((value as { data?: unknown }).data)
  ) {
    bytes = Uint8Array.from((value as { data: number[] }).data);
  }
  if (!bytes || bytes.length !== 64) return null;
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
