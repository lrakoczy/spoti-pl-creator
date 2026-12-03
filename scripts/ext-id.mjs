import { createHash } from "node:crypto";

/** Chrome's extension ID: the first 32 hex digits of SHA-256 of the public key, written with letters a–p. */
export function extensionIdFromKey(base64Der) {
  const hash = createHash("sha256").update(Buffer.from(base64Der, "base64")).digest("hex").slice(0, 32);
  return [...hash].map((h) => String.fromCharCode("a".charCodeAt(0) + parseInt(h, 16))).join("");
}
