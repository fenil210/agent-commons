import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/migrations", { recursive: true });

const result = spawnSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", "dist"], { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status ?? 1);

cpSync("migrations", "dist/migrations", { recursive: true });
const wrangler = readFileSync("wrangler.jsonc", "utf8");
writeFileSync("dist/wrangler.jsonc", wrangler);
writeFileSync(
  "dist/README.txt",
  [
    "Agent Commons build artifact",
    "",
    "dist/index.js (or the worker bundle wrangler emitted) is the Worker script.",
    "dist/migrations/*.sql are the D1 migrations.",
    "Apply migrations to D1, then upload the worker with the DB and HUB bindings.",
    "Required secrets: OWNER_PASSWORD, SESSION_SECRET.",
    "Durable Object class: CommonsHub (SQLite).",
    "",
  ].join("\n"),
);
console.log("Build artifact written to dist/");
