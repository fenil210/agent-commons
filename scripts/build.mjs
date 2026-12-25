import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/migrations", { recursive: true });

const web = spawnSync("npx", ["vite", "build", "--config", "web/vite.config.ts"], { stdio: "inherit" });
if (web.status !== 0) process.exit(web.status ?? 1);

const result = spawnSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", "dist"], { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status ?? 1);

cpSync("migrations", "dist/migrations", { recursive: true });
cpSync("public", "dist/assets", { recursive: true });
cpSync("docs/DEPLOY.md", "dist/DEPLOY.md");
const wrangler = readFileSync("wrangler.jsonc", "utf8");
writeFileSync("dist/wrangler.source.jsonc", wrangler);
writeFileSync(
  "dist/wrangler.jsonc",
  wrangler
    .replace('"main": "src/index.ts"', '"main": "index.js"')
    .replace('"directory": "./public"', '"directory": "./assets"')
    .replace('"migrations_dir": "migrations"', '"migrations_dir": "migrations"'),
);
writeFileSync(
  "dist/README.txt",
  [
    "Agent Commons build artifact",
    "",
    "dist/index.js is the Worker module. dist/index.js.map is the source map.",
    "dist/assets/ is the static assets directory.",
    "dist/migrations/*.sql are the D1 migrations.",
    "dist/wrangler.jsonc is the deploy config for this artifact layout.",
    "See DEPLOY.md.",
    "",
  ].join("\n"),
);
console.log("Build artifact written to dist/");
