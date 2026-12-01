// Runs a command with the local DB up: node scripts/with-db.mjs prisma db push
import { spawn } from "node:child_process";
import { ensureLocalDb } from "./pg.mjs";
const db = await ensureLocalDb();
const [cmd, ...args] = process.argv.slice(2);
const child = spawn(`npx ${cmd} ${args.join(" ")}`, { stdio: "inherit", shell: true, env: process.env });
child.on("exit", async (code) => { await db.stop(); process.exit(code ?? 0); });
