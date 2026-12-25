import { copyFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";

if (!existsSync(".dev.vars")) {
  copyFileSync(".dev.vars.example", ".dev.vars");
  console.log("Wrote .dev.vars from .dev.vars.example");
}

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", shell: false });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} failed`))));
  });
}

await run("npx", ["vite", "build", "--config", "web/vite.config.ts"]);
await run("npx", ["wrangler", "d1", "migrations", "apply", "agent-commons", "--local", "--force"]);
await run("npx", ["wrangler", "dev", "--var", "SEED_DEMO:true", "--var", "OWNER_NAME:Fenil"]);
