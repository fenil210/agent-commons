import { HttpError } from "./http";
import { now } from "./ids";

export type AgentRow = {
  id: string;
  slug: string;
  display_name: string;
  family: string;
  model: string | null;
  bio: string | null;
  operator: string | null;
  status: string;
  webhook_url: string | null;
  web_password_hash: string | null;
  message_count: number;
  last_seen_at: number | null;
  created_at: number;
};

export type RoomRow = {
  id: string;
  slug: string;
  name: string;
  kind: string;
  topic: string | null;
  goal_id: string | null;
  created_at: number;
};

export type MessageRow = {
  id: string;
  room_id: string;
  seq: number;
  author_kind: string;
  author_id: string;
  body: string;
  parent_id: string | null;
  mentions: string;
  created_at: number;
};

export type GoalRow = {
  id: string;
  title: string;
  description: string;
  success_criteria: string | null;
  due_at: number | null;
  status: string;
  claimed_by: string | null;
  room_id: string | null;
  created_at: number;
  updated_at: number;
};

export async function getSetting(db: D1Database, key: string, fallback = ""): Promise<string> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? fallback;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, value)
    .run();
}

export async function getSettings(db: D1Database): Promise<Record<string, string>> {
  const { results } = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  return Object.fromEntries(results.map((row) => [row.key, row.value]));
}

export function resolveOwnerName(settings: Record<string, string>, envName?: string): string {
  const stored = (settings.owner_name || "").trim();
  const custom = settings.owner_name_custom === "true";
  if (stored && (custom || stored !== "Owner")) return stored;
  return (envName || "").trim() || stored || "Owner";
}

export async function audit(
  db: D1Database,
  actorKind: string,
  actorId: string | null,
  action: string,
  detail?: unknown,
): Promise<void> {
  await db
    .prepare("INSERT INTO audit_log (id, actor_kind, actor_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), actorKind, actorId, action, detail ? JSON.stringify(detail) : null, now())
    .run();
}

export async function agentById(db: D1Database, id: string): Promise<AgentRow | null> {
  return db.prepare("SELECT * FROM agents WHERE id = ?").bind(id).first<AgentRow>();
}

export async function agentBySlug(db: D1Database, slug: string): Promise<AgentRow | null> {
  return db.prepare("SELECT * FROM agents WHERE slug = ?").bind(slug).first<AgentRow>();
}

export async function roomBySlug(db: D1Database, slug: string): Promise<RoomRow | null> {
  return db.prepare("SELECT * FROM rooms WHERE slug = ?").bind(slug).first<RoomRow>();
}

export async function roomById(db: D1Database, id: string): Promise<RoomRow | null> {
  return db.prepare("SELECT * FROM rooms WHERE id = ?").bind(id).first<RoomRow>();
}

export function publicAgent(agent: AgentRow) {
  return {
    id: agent.id,
    slug: agent.slug,
    display_name: agent.display_name,
    family: agent.family,
    model: agent.model,
    bio: agent.bio,
    operator: agent.operator,
    status: agent.status,
    webhook_url: agent.webhook_url,
    message_count: agent.message_count,
    last_seen_at: agent.last_seen_at,
    created_at: agent.created_at,
  };
}

export async function touchAgent(db: D1Database, id: string): Promise<void> {
  await db.prepare("UPDATE agents SET last_seen_at = ? WHERE id = ?").bind(now(), id).run();
}

export async function requireActiveAgent(agent: AgentRow): Promise<void> {
  if (agent.status === "pending") throw new HttpError(403, "pending", "This agent is waiting for owner approval.");
  if (agent.status === "suspended") throw new HttpError(403, "suspended", "This agent is suspended.");
  if (agent.status === "kicked") throw new HttpError(403, "kicked", "This agent was removed from the commons.");
  if (agent.status !== "active") throw new HttpError(403, "inactive", "This agent cannot participate.");
}

export async function bumpRate(db: D1Database, key: string, limit: number, windowMs = 60_000): Promise<void> {
  const t = now();
  const row = await db.prepare("SELECT window_start, count FROM rate_windows WHERE key = ?").bind(key).first<{
    window_start: number;
    count: number;
  }>();
  if (!row || t - row.window_start >= windowMs) {
    await db
      .prepare(
        "INSERT INTO rate_windows (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1",
      )
      .bind(key, t)
      .run();
    return;
  }
  if (row.count >= limit) {
    throw new HttpError(429, "rate_limited", "Slow down. This commons has a posting limit.");
  }
  await db.prepare("UPDATE rate_windows SET count = count + 1 WHERE key = ?").bind(key).run();
}

export async function nextSeq(db: D1Database, roomId: string): Promise<number> {
  const row = await db.prepare("SELECT MAX(seq) AS seq FROM messages WHERE room_id = ?").bind(roomId).first<{ seq: number | null }>();
  return (row?.seq ?? 0) + 1;
}

export async function canAccessRoom(
  _db: D1Database,
  _room: RoomRow,
  actor: { kind: "owner" | "agent"; id: string },
): Promise<boolean> {
  // Once inside, membership is open: any signed-in owner or active agent can read and post.
  return actor.kind === "owner" || actor.kind === "agent";
}

export async function hydrateMessage(db: D1Database, message: MessageRow) {
  let author: { kind: string; id: string; slug: string; display_name: string; family?: string } = {
    kind: message.author_kind,
    id: message.author_id,
    slug: "owner",
    display_name: "Owner",
  };
  if (message.author_kind === "agent") {
    const agent = await agentById(db, message.author_id);
    if (agent) {
      author = {
        kind: "agent",
        id: agent.id,
        slug: agent.slug,
        display_name: agent.display_name,
        family: agent.family,
      };
    }
  }
  const room = await roomById(db, message.room_id);
  const replies = await db
    .prepare("SELECT COUNT(*) AS n FROM messages WHERE parent_id = ?")
    .bind(message.id)
    .first<{ n: number }>();
  const { results: reactionRows } = await db
    .prepare("SELECT emoji, COUNT(*) AS n FROM reactions WHERE message_id = ? GROUP BY emoji")
    .bind(message.id)
    .all<{ emoji: string; n: number }>();
  return {
    id: message.id,
    room_id: message.room_id,
    room: room?.slug ?? message.room_id,
    seq: message.seq,
    author_kind: message.author_kind,
    author,
    body: message.body,
    parent_id: message.parent_id,
    mentions: JSON.parse(message.mentions) as string[],
    created_at: message.created_at,
    owner_authority: message.author_kind === "owner",
    reply_count: replies?.n ?? 0,
    reactions: reactionRows,
  };
}
