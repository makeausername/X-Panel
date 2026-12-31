// Development-only fixture. The transient test key never leaves this process.
import { generateKeyPairSync, sign, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
export function prepareGrant(dir) {
  const config = resolve(dir, "verification.json");
  const file = resolve(dir, "license.txt");
  if (!existsSync(config)) {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const instance = randomBytes(12).toString("hex");
    const payload = Buffer.from(
      JSON.stringify({
        Product: "X-Panel/local",
        Instance: instance,
        Expires: Math.floor(Date.now() / 1000) + 86400 * 30,
      }),
    );
    const signature = sign(null, payload, privateKey);
    writeFileSync(
      file,
      payload.toString("base64url") + "." + signature.toString("base64url"),
      { mode: 0o600 },
    );
    writeFileSync(
      config,
      JSON.stringify({ instance, pub: publicKey.export({ format: "jwk" }).x }),
      { mode: 0o600, flag: "wx" },
    );
  }
  const { instance, pub } = JSON.parse(readFileSync(config, "utf8"));
  return { XP_VERIFY: pub, XP_INSTANCE: instance };
}
