import { ensureLocalDb, LOCAL_URL } from "./pg.mjs";
const db = await ensureLocalDb();
console.log(db.started ? `Local PostgreSQL running: ${LOCAL_URL}` : "Database already running / external database configured.");
if (db.started) {
  const stop = async () => { await db.stop(); process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
}
