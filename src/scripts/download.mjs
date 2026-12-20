// Cache complete downloads only. Pin the exact archives used for the Windows release.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const pinned = {
  "python-3.14.3.zip": "ef63a18b486268cbfd1fa59e7b6094c42521b25f0184af8b267e1718dd0cb3a5",
  "salamander_grand_piano.zip": "ec1ead3ab0f428428ce38498baf4eb26857fc818cbfb7a79dba8bbf01438fee1",
  "salamander_drumkit.zip": "94ccb292a0fe78927a8e154ea23dd6d09a6e551bc1ce911c33efd5b616167edb",
  "fireplace_crackle_pd.ogg": "0fb9fb4a44fe378ceffb2b80d0cf420e28404e04f5f200b7bc0205eadeebc8d4",
  ...(process.platform === "win32" ? {
    "sfizz.zip": "7431cbe9b7f2e71a9ff4b12fbbe82c766dbf75b1eedecca627e7506cb06a9fcc",
    "dragonfly_reverb.zip": "ca5f35f9dcd9a33f06490d3c92f04061a1a798cb81257d5ca5851bdda0824c66",
    "tal_reverb_4.zip": "cb01267ebd22fd6484e3d914070809eae1bf59a91c95c9491a9f1f8453c3209f",
    "tdr_kotelnikov.zip": "dfc2d3ad466352ab9efe63841f6051b33097e717ed822e3ff5e9321276bf18f4",
    "tdr_molotok.zip": "438f2de9c91540fc033aed9a68968311c5a3fa67a948e6104f918cc094c7f0d0",
    "tdr_nova.zip": "9bb52d042bd95dd85456da66316347a00d865d9d3f6652333e1a2bc195cb8907",
  } : {}),
};

export function downloadFile(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const expected = pinned[path.basename(dest)];
  const valid = file => fs.existsSync(file) && fs.statSync(file).size > 0 &&
    (!expected || createHash("sha256").update(fs.readFileSync(file)).digest("hex") === expected);
  if (valid(dest)) {
    console.log("  [Cache] " + path.basename(dest));
    return;
  }
  const part = dest + ".part";
  try {
    execFileSync(process.platform === "win32" ? "curl.exe" : "curl", [
      "-fL", "--progress-bar", "--retry", "3", "--connect-timeout", "20",
      "--speed-time", "90", "--speed-limit", "256", "-o", part, url,
    ], {stdio: "inherit"});
  } catch (err) {
    if (err.code !== "ENOENT" || process.platform === "win32") throw err;
    execFileSync("wget", ["-O", part, url], {stdio: "inherit"});
  }
  if (!valid(part)) throw new Error("下载内容与发布版不一致，未解压或运行。请检查来源或放入对应版本的缓存文件 " + dest);
  fs.renameSync(part, dest);
}
