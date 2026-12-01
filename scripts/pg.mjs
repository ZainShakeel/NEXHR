// Local embedded PostgreSQL for development (no Docker / install needed).
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

export const PG_PORT = Number(process.env.LOCAL_PG_PORT || 54329);
export const LOCAL_URL = `postgresql://nexhr:nexhr@localhost:${PG_PORT}/nexhr`;
const dataDir = path.resolve(".data", "pg");

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
  });
}

/** Loads .env into process.env (without overriding) and returns the DB url in use. */
export function loadEnv() {
  for (const f of [".env.local", ".env"]) {
    if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (!m || line.trim().startsWith("#")) continue;
      const val = m[2].replace(/^["']|["']$/g, "");
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
  }
  if (!process.env.DATABASE_URL) process.env.DATABASE_URL = LOCAL_URL;
  return process.env.DATABASE_URL;
}

/** Starts the embedded DB when DATABASE_URL points at it. Returns a stop() fn. */
export async function ensureLocalDb() {
  const url = loadEnv();
  if (!url.includes(`localhost:${PG_PORT}`)) return { started: false, stop: async () => {} };
  if (await portOpen(PG_PORT)) return { started: false, stop: async () => {} };
  const fresh = !fs.existsSync(path.join(dataDir, "PG_VERSION"));
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir, user: "nexhr", password: "nexhr", port: PG_PORT, persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {}, onError: (e) => { const s = String(e); if (/FATAL|PANIC/.test(s)) console.error(s); },
  });
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase("nexhr");
  return { started: true, fresh, stop: () => pg.stop() };
}
