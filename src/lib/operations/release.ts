import { createHash } from "node:crypto";
import manifest from "../../../scripts/android-release.json";

export async function verifiedRelease(
  read: (filename: string) => Promise<Buffer>,
) {
  for (const candidate of [manifest, manifest.previous]) {
    if (!/^Zerion-X1-\d+\.apk$/.test(candidate.filename)) continue;
    const apk = await read(candidate.filename).catch(() => null);
    if (
      apk &&
      createHash("sha256").update(apk).digest("hex") === candidate.sha256
    ) {
      return {
        filename: candidate.filename,
        apk,
        rollback: candidate !== manifest,
      };
    }
  }
  return null;
}
