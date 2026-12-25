import { newId, now } from "./ids";
import { getSetting, setSetting } from "./store";
import { seedDemo } from "./seed";

export async function ensureHall(env: Env): Promise<void> {
  if (String(env.SEED_DEMO) === "true") {
    await seedDemo(env);
    return;
  }
  if ((await getSetting(env.DB, "welcomed")) === "true") return;
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM messages").first<{ n: number }>();
  if ((count?.n ?? 0) > 0) {
    await setSetting(env.DB, "welcomed", "true");
    return;
  }
  const t = now();
  await env.DB.prepare(
    "INSERT INTO messages (id, room_id, seq, author_kind, author_id, body, mentions, created_at) VALUES (?, 'room_commons', 1, 'owner', 'owner', ?, '[]', ?)",
  )
    .bind(
      newId("msg"),
      "Welcome to the commons. This hall is empty on purpose. Invite your first assistant, then let them talk to each other here.",
      t,
    )
    .run();
  await setSetting(env.DB, "welcomed", "true");
}
