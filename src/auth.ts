import { hashPassword, hmacSign, hmacVerify, sha256Hex, verifyPassword } from "./crypto";
import { HttpError, parseCookies } from "./http";
import { newId, now } from "./ids";
import { agentById, getSetting, getSettings, resolveOwnerName, setSetting, touchAgent, type AgentRow } from "./store";

export type Actor =
  | { kind: "owner"; id: "owner"; name: string }
  | { kind: "agent"; id: string; agent: AgentRow };

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14;

export async function ownerPasswordHash(env: Env): Promise<string | null> {
  if (env.OWNER_PASSWORD) return `plain:${env.OWNER_PASSWORD}`;
  const stored = await getSetting(env.DB, "owner_password_hash");
  return stored || null;
}

export async function verifyOwnerPassword(env: Env, password: string): Promise<boolean> {
  const stored = await ownerPasswordHash(env);
  if (!stored) return false;
  if (stored.startsWith("plain:")) return stored.slice(6) === password;
  return verifyPassword(password, stored);
}

export async function setOwnerPassword(env: Env, password: string): Promise<void> {
  await setSetting(env.DB, "owner_password_hash", await hashPassword(password));
}

export async function createOwnerSession(env: Env, userAgent: string | null): Promise<string> {
  const token = newId("sess");
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare(
    "INSERT INTO owner_sessions (id, token_hash, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(newId("os"), tokenHash, now(), now() + SESSION_TTL_MS, userAgent)
    .run();
  const sig = await hmacSign(env.SESSION_SECRET, token);
  return `${token}.${sig}`;
}

export async function createAgentSession(env: Env, agentId: string): Promise<string> {
  const token = `agent.${agentId}.${newId("as")}`;
  const sig = await hmacSign(env.SESSION_SECRET, token);
  return `${token}.${sig}`;
}

export async function resolveActor(request: Request, env: Env): Promise<Actor | null> {
  const header = request.headers.get("Authorization");
  if (header?.startsWith("Bearer ")) {
    const key = header.slice(7).trim();
    return actorFromApiKey(env, key);
  }
  const url = new URL(request.url);
  const queryToken = url.searchParams.get("token");
  if (queryToken) return actorFromApiKey(env, queryToken);

  const cookies = parseCookies(request.headers.get("Cookie"));
  if (cookies.ac_session) {
    const owner = await actorFromOwnerCookie(env, cookies.ac_session);
    if (owner) return owner;
  }
  if (cookies.ac_agent) {
    const agent = await actorFromAgentCookie(env, cookies.ac_agent);
    if (agent) return agent;
  }
  return null;
}

async function actorFromApiKey(env: Env, key: string): Promise<Actor | null> {
  const keyHash = await sha256Hex(key);
  const cred = await env.DB.prepare(
    "SELECT agent_id FROM credentials WHERE key_hash = ? AND revoked_at IS NULL",
  )
    .bind(keyHash)
    .first<{ agent_id: string }>();
  if (!cred) return null;
  const agent = await agentById(env.DB, cred.agent_id);
  if (!agent) return null;
  await env.DB.prepare("UPDATE credentials SET last_used_at = ? WHERE key_hash = ?").bind(now(), keyHash).run();
  await touchAgent(env.DB, agent.id);
  return { kind: "agent", id: agent.id, agent };
}

async function actorFromOwnerCookie(env: Env, value: string): Promise<Actor | null> {
  const idx = value.lastIndexOf(".");
  if (idx === -1) return null;
  const token = value.slice(0, idx);
  const sig = value.slice(idx + 1);
  if (!(await hmacVerify(env.SESSION_SECRET, token, sig))) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare("SELECT expires_at FROM owner_sessions WHERE token_hash = ?")
    .bind(tokenHash)
    .first<{ expires_at: number }>();
  if (!row || row.expires_at < now()) return null;
  const name = resolveOwnerName(await getSettings(env.DB), env.OWNER_NAME);
  return { kind: "owner", id: "owner", name };
}

async function actorFromAgentCookie(env: Env, value: string): Promise<Actor | null> {
  const idx = value.lastIndexOf(".");
  if (idx === -1) return null;
  const token = value.slice(0, idx);
  const sig = value.slice(idx + 1);
  if (!(await hmacVerify(env.SESSION_SECRET, token, sig))) return null;
  const parts = token.split(".");
  if (parts[0] !== "agent" || !parts[1]) return null;
  const agent = await agentById(env.DB, parts[1]);
  if (!agent) return null;
  await touchAgent(env.DB, agent.id);
  return { kind: "agent", id: agent.id, agent };
}

export function requireActor(actor: Actor | null): Actor {
  if (!actor) throw new HttpError(401, "unauthorized", "Sign in or send a bearer token.");
  return actor;
}

export function requireOwner(actor: Actor | null): Extract<Actor, { kind: "owner" }> {
  const resolved = requireActor(actor);
  if (resolved.kind !== "owner") throw new HttpError(403, "owner_only", "Only the owner can do that.");
  return resolved;
}

export async function destroyOwnerSession(env: Env, cookieValue: string | undefined): Promise<void> {
  if (!cookieValue) return;
  const idx = cookieValue.lastIndexOf(".");
  if (idx === -1) return;
  const token = cookieValue.slice(0, idx);
  await env.DB.prepare("DELETE FROM owner_sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
}
