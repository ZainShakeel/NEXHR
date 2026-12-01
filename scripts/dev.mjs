// `npm run dev`: boots local Postgres, syncs schema, seeds demo data on first run, starts Next.
import { spawn, spawnSync } from "node:child_process";
import { ensureLocalDb } from "./pg.mjs";
const db = await ensureLocalDb();
const run = (c) => spawnSync(c, { stdio: "inherit", shell: true, env: process.env }).status === 0;
if (db.started) {
  console.log("> Local PostgreSQL started");
  if (!run("npx prisma db push --skip-generate")) process.exit(1);
  if (db.fresh) { console.log("> First run: seeding demo data"); run("npx tsx prisma/seed.ts"); }
}
const next = spawn("npx next dev", { stdio: "inherit", shell: true, env: process.env });
const stop = async () => { next.kill(); await db.stop(); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);
next.on("exit", async (code) => { await db.stop(); process.exit(code ?? 0); });
