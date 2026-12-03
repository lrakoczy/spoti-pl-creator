// Gives the unpacked extension a stable ID: writes the public key into manifest.json ("key")
// and the private key into key.pem (git-ignored; needed only to pack a .crx).
// The ID matters because it is part of OLLAMA_ORIGINS and of the Spotify Redirect URI.
import { createHash, generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = join(root, "manifest.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));

export function extensionIdFromKey(base64Der) {
  const hash = createHash("sha256").update(Buffer.from(base64Der, "base64")).digest("hex").slice(0, 32);
  return [...hash].map((h) => String.fromCharCode("a".charCodeAt(0) + parseInt(h, 16))).join("");
}

if (manifest.key && !process.argv.includes("--force")) {
  console.log(`manifest.json already has a key. Extension ID: ${extensionIdFromKey(manifest.key)}`);
  console.log("(use --force to generate a new one; the ID would change)");
} else {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const der = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  if (!existsSync(join(root, "key.pem")) || process.argv.includes("--force")) {
    writeFileSync(join(root, "key.pem"), privateKey.export({ type: "pkcs8", format: "pem" }));
  }
  manifest.key = der;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`Key written to manifest.json. Extension ID: ${extensionIdFromKey(der)}`);
}
