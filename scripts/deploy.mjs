import { spawnSync } from "node:child_process";

function run(args) {
  const result = spawnSync("npx", args, { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(["wrangler", "d1", "migrations", "apply", "agent-commons", "--remote", "--force"]);
run(["wrangler", "deploy"]);
