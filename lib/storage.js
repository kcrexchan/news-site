import { getCloudflareContext } from "@opennextjs/cloudflare";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// Returns the Worker env ({ TETRIS_LEADERBOARD: R2 bucket }) on Cloudflare, or
// — when LOCAL_STORAGE_DIR is set (Docker self-host) — an env whose bucket is a
// file-backed implementation of the R2 subset the leaderboard routes use:
//   get(key) -> { text(), httpEtag } | null
//   put(key, body, { httpEtag }) -> throws { status: 412 } if the stored etag differs
export function getEnv() {
  const dir = process.env.LOCAL_STORAGE_DIR;
  if (dir) return { TETRIS_LEADERBOARD: fileBucket(dir) };
  return getCloudflareContext().env;
}

const globalLock = globalThis.__fileBucketLock || (globalThis.__fileBucketLock = { p: Promise.resolve() });

function fileBucket(root) {
  const resolve = (key) => {
    const p = path.resolve(root, key);
    if (!p.startsWith(path.resolve(root) + path.sep)) throw new Error("bad key");
    return p;
  };
  const etagOf = (text) => '"' + crypto.createHash("md5").update(text).digest("hex") + '"';
  return {
    async get(key) {
      let text;
      try { text = await fs.promises.readFile(resolve(key), "utf8"); } catch (e) {
        if (e.code === "ENOENT") return null;
        throw e;
      }
      return { text: async () => text, httpEtag: etagOf(text) };
    },
    put(key, body, opts = {}) {
      // Serialise writes so the etag check + write is atomic within this process.
      const run = globalLock.p.then(async () => {
        const file = resolve(key);
        if (opts.httpEtag) {
          let cur = null;
          try { cur = etagOf(await fs.promises.readFile(file, "utf8")); } catch {}
          if (cur !== opts.httpEtag) { const err = new Error("precondition failed"); err.status = 412; throw err; }
        }
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        const tmp = file + ".tmp";
        await fs.promises.writeFile(tmp, typeof body === "string" ? body : Buffer.from(body));
        await fs.promises.rename(tmp, file);
      });
      globalLock.p = run.catch(() => {});
      return run;
    },
  };
}
