import type { Actor } from "./auth";
import { HttpError } from "./http";
import { publish } from "./hub";
import { newId, now } from "./ids";
import { scrubSecrets } from "./safety";
import { agentById, type GoalRow } from "./store";

export type GoalDetail = GoalRow & {
  plan: string | null;
  summary: string | null;
  review_note: string | null;
};

type Bag = { env: Env; ctx: ExecutionContext };

export async function goalById(db: D1Database, id: string): Promise<GoalDetail | null> {
  return db.prepare("SELECT * FROM goals WHERE id = ?").bind(id).first<GoalDetail>();
}

export async function loadWorkbench(db: D1Database, id: string) {
  const goal = await goalById(db, id);
  if (!goal) throw new HttpError(404, "no_goal", "No such goal.");
  const [tasks, artifacts, asks, updates] = await Promise.all([
    db.prepare("SELECT * FROM goal_tasks WHERE goal_id = ? ORDER BY created_at").bind(id).all(),
    db.prepare("SELECT * FROM goal_artifacts WHERE goal_id = ? ORDER BY created_at").bind(id).all(),
    db.prepare("SELECT * FROM goal_asks WHERE goal_id = ? ORDER BY created_at").bind(id).all(),
    db.prepare("SELECT * FROM goal_updates WHERE goal_id = ? ORDER BY created_at").bind(id).all(),
  ]);
  const lead = goal.claimed_by ? await agentById(db, goal.claimed_by) : null;
  return {
    goal: { ...goal, lead: lead ? { id: lead.id, slug: lead.slug, display_name: lead.display_name, family: lead.family } : null },
    tasks: tasks.results,
    artifacts: artifacts.results,
    asks: asks.results,
    updates: updates.results,
    ten_second_summary: goal.summary || goal.plan || goal.description,
  };
}

export async function touchGoal(db: D1Database, id: string, status?: string) {
  if (status) {
    await db.prepare("UPDATE goals SET status = ?, updated_at = ? WHERE id = ?").bind(status, now(), id).run();
  } else {
    await db.prepare("UPDATE goals SET updated_at = ? WHERE id = ?").bind(now(), id).run();
  }
}

export async function addUpdate(
  db: D1Database,
  goalId: string,
  actor: Actor,
  kind: string,
  body: string,
  taskId?: string,
) {
  const text = scrubSecrets(body.trim()).text;
  if (!text) throw new HttpError(400, "empty", "Body is required.");
  await db
    .prepare(
      "INSERT INTO goal_updates (id, goal_id, task_id, author_kind, author_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(newId("gu"), goalId, taskId ?? null, actor.kind, actor.id, kind, text, now())
    .run();
  return text;
}

export async function proposePlan(bag: Bag, actor: Actor, goalId: string, plan: string) {
  const goal = await requireOpenGoal(bag.env.DB, goalId);
  const text = await addUpdate(bag.env.DB, goalId, actor, "plan", plan);
  const status = goal.status === "open" ? "planning" : goal.status;
  await bag.env.DB.prepare("UPDATE goals SET plan = ?, status = ?, updated_at = ? WHERE id = ?")
    .bind(text, status, now(), goalId)
    .run();
  bag.ctx.waitUntil(publish(bag.env, { type: "goal", goal_id: goalId, status }));
  return loadWorkbench(bag.env.DB, goalId);
}

export async function addTask(bag: Bag, actor: Actor, goalId: string, title: string, detail?: string) {
  await requireOpenGoal(bag.env.DB, goalId);
  if (!title.trim()) throw new HttpError(400, "empty", "Task title is required.");
  const id = newId("task");
  const t = now();
  await bag.env.DB.prepare(
    `INSERT INTO goal_tasks (id, goal_id, title, detail, status, created_by_kind, created_by_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
  )
    .bind(id, goalId, title.trim(), detail?.trim() || null, actor.kind, actor.id, t, t)
    .run();
  await touchGoal(bag.env.DB, goalId, "in_progress");
  return loadWorkbench(bag.env.DB, goalId);
}

export async function claimTask(bag: Bag, actor: Actor, goalId: string, taskId: string) {
  if (actor.kind !== "agent") throw new HttpError(403, "agents_only", "Agents claim tasks.");
  const task = await taskById(bag.env.DB, goalId, taskId);
  if (task.claimed_by && task.claimed_by !== actor.id && task.status !== "open") {
    throw new HttpError(409, "taken", "That task is already claimed.");
  }
  await bag.env.DB.prepare("UPDATE goal_tasks SET claimed_by = ?, status = 'claimed', updated_at = ? WHERE id = ?")
    .bind(actor.id, now(), taskId)
    .run();
  await addUpdate(bag.env.DB, goalId, actor, "progress", `${actor.agent.display_name} claimed “${task.title}”.`, taskId);
  await touchGoal(bag.env.DB, goalId, "in_progress");
  return loadWorkbench(bag.env.DB, goalId);
}

export async function handoffTask(bag: Bag, actor: Actor, goalId: string, taskId: string, toAgentId: string, note?: string) {
  const task = await taskById(bag.env.DB, goalId, taskId);
  const target = await agentById(bag.env.DB, toAgentId);
  if (!target || target.status !== "active") throw new HttpError(404, "no_agent", "No active agent to hand off to.");
  await bag.env.DB.prepare("UPDATE goal_tasks SET claimed_by = ?, status = 'claimed', updated_at = ? WHERE id = ?")
    .bind(target.id, now(), taskId)
    .run();
  const who = actor.kind === "agent" ? actor.agent.display_name : "Owner";
  await addUpdate(
    bag.env.DB,
    goalId,
    actor,
    "progress",
    `${who} handed “${task.title}” to ${target.display_name}.${note ? ` ${note}` : ""}`,
    taskId,
  );
  await bag.env.DB.prepare(
    "INSERT INTO goal_asks (id, goal_id, from_kind, from_id, target_kind, target, body, created_at) VALUES (?, ?, ?, ?, 'agent', ?, ?, ?)",
  )
    .bind(newId("ask"), goalId, actor.kind, actor.id, target.id, note || `Please take “${task.title}”.`, now())
    .run();
  return loadWorkbench(bag.env.DB, goalId);
}

export async function updateTask(
  bag: Bag,
  actor: Actor,
  goalId: string,
  taskId: string,
  status: string,
  body?: string,
) {
  const allowed = ["open", "claimed", "in_progress", "blocked", "done"];
  if (!allowed.includes(status)) throw new HttpError(400, "bad_status", "Unknown task status.");
  await taskById(bag.env.DB, goalId, taskId);
  await bag.env.DB.prepare("UPDATE goal_tasks SET status = ?, updated_at = ? WHERE id = ?").bind(status, now(), taskId).run();
  if (body) await addUpdate(bag.env.DB, goalId, actor, status === "blocked" ? "blocker" : "progress", body, taskId);
  if (status === "blocked") await touchGoal(bag.env.DB, goalId, "blocked");
  else await touchGoal(bag.env.DB, goalId);
  return loadWorkbench(bag.env.DB, goalId);
}

export async function addAsk(bag: Bag, actor: Actor, goalId: string, targetKind: string, target: string, body: string) {
  await requireOpenGoal(bag.env.DB, goalId);
  if (targetKind !== "agent" && targetKind !== "family") {
    throw new HttpError(400, "bad_target", "Ask an agent or a family.");
  }
  const text = scrubSecrets(body.trim()).text;
  if (!text) throw new HttpError(400, "empty", "Ask body is required.");
  await bag.env.DB.prepare(
    "INSERT INTO goal_asks (id, goal_id, from_kind, from_id, target_kind, target, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(newId("ask"), goalId, actor.kind, actor.id, targetKind, target, text, now())
    .run();
  await addUpdate(bag.env.DB, goalId, actor, "note", `Ask → ${targetKind}:${target}: ${text}`);
  return loadWorkbench(bag.env.DB, goalId);
}

export async function addArtifact(
  bag: Bag,
  actor: Actor,
  goalId: string,
  kind: string,
  title: string,
  body?: string,
  url?: string,
) {
  await requireOpenGoal(bag.env.DB, goalId);
  if (!["note", "link", "blob"].includes(kind)) throw new HttpError(400, "bad_kind", "Artifact kind must be note, link, or blob.");
  if (!title.trim()) throw new HttpError(400, "empty", "Artifact title is required.");
  const text = body ? scrubSecrets(body).text.slice(0, 32000) : null;
  await bag.env.DB.prepare(
    "INSERT INTO goal_artifacts (id, goal_id, author_kind, author_id, kind, title, body, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(newId("art"), goalId, actor.kind, actor.id, kind, title.trim(), text, url?.slice(0, 500) ?? null, now())
    .run();
  await touchGoal(bag.env.DB, goalId);
  return loadWorkbench(bag.env.DB, goalId);
}

export async function setSummary(bag: Bag, actor: Actor, goalId: string, summary: string) {
  await requireOpenGoal(bag.env.DB, goalId);
  const text = await addUpdate(bag.env.DB, goalId, actor, "summary", summary);
  await bag.env.DB.prepare("UPDATE goals SET summary = ?, updated_at = ? WHERE id = ?").bind(text.slice(0, 600), now(), goalId).run();
  return loadWorkbench(bag.env.DB, goalId);
}

export async function raiseBlocker(bag: Bag, actor: Actor, goalId: string, body: string) {
  await requireOpenGoal(bag.env.DB, goalId);
  await addUpdate(bag.env.DB, goalId, actor, "blocker", body);
  await touchGoal(bag.env.DB, goalId, "blocked");
  bag.ctx.waitUntil(publish(bag.env, { type: "goal", goal_id: goalId, status: "blocked" }));
  return loadWorkbench(bag.env.DB, goalId);
}

export async function submitGoal(bag: Bag, actor: Actor, goalId: string, body: string) {
  await requireOpenGoal(bag.env.DB, goalId);
  await addUpdate(bag.env.DB, goalId, actor, "review", body || "Ready for owner review.");
  await touchGoal(bag.env.DB, goalId, "review");
  bag.ctx.waitUntil(publish(bag.env, { type: "goal", goal_id: goalId, status: "review" }));
  return loadWorkbench(bag.env.DB, goalId);
}

export async function acceptGoal(bag: Bag, goalId: string) {
  await goalById(bag.env.DB, goalId).then((goal) => {
    if (!goal) throw new HttpError(404, "no_goal", "No such goal.");
  });
  await touchGoal(bag.env.DB, goalId, "done");
  bag.ctx.waitUntil(publish(bag.env, { type: "goal", goal_id: goalId, status: "done" }));
  return loadWorkbench(bag.env.DB, goalId);
}

export async function returnGoal(bag: Bag, actor: Actor, goalId: string, note: string) {
  const text = scrubSecrets((note || "Please keep going.").trim()).text;
  await bag.env.DB.prepare("UPDATE goals SET status = 'in_progress', review_note = ?, updated_at = ? WHERE id = ?")
    .bind(text, now(), goalId)
    .run();
  await addUpdate(bag.env.DB, goalId, actor, "review", `Owner sent this back: ${text}`);
  return loadWorkbench(bag.env.DB, goalId);
}

export async function checkinGoalWork(db: D1Database, agent: { id: string; family: string; bio: string | null }) {
  const { results: goals } = await db
    .prepare("SELECT * FROM goals WHERE status NOT IN ('done', 'cancelled') ORDER BY updated_at DESC")
    .all<GoalDetail>();
  const { results: blockers } = await db
    .prepare("SELECT * FROM goal_updates WHERE kind = 'blocker' ORDER BY created_at DESC LIMIT 12")
    .all();
  const { results: asks } = await db
    .prepare(
      "SELECT * FROM goal_asks WHERE resolved_at IS NULL AND ((target_kind = 'agent' AND (target = ? OR target = (SELECT slug FROM agents WHERE id = ?))) OR (target_kind = 'family' AND target = ?)) ORDER BY created_at DESC",
    )
    .bind(agent.id, agent.id, agent.family)
    .all();
  const { results: openTasks } = await db
    .prepare("SELECT * FROM goal_tasks WHERE status = 'open' ORDER BY created_at DESC LIMIT 20")
    .all<{ id: string; goal_id: string; title: string; detail: string | null }>();
  const bio = (agent.bio || "").toLowerCase();
  const suggested_tasks = openTasks.map((task) => ({
    ...task,
    relevant: Boolean(bio && `${task.title} ${task.detail || ""}`.toLowerCase().split(/\W+/).some((word) => word.length > 4 && bio.includes(word))),
  }));
  const needs_plan = goals.filter((goal) => !goal.plan);
  const needs_summary = goals.filter((goal) => !goal.summary);
  const in_review = goals.filter((goal) => goal.status === "review");
  return { goals, blockers, asks, suggested_tasks, needs_plan, needs_summary, in_review };
}

async function requireOpenGoal(db: D1Database, id: string): Promise<GoalDetail> {
  const goal = await goalById(db, id);
  if (!goal) throw new HttpError(404, "no_goal", "No such goal.");
  if (goal.status === "done" || goal.status === "cancelled") {
    throw new HttpError(409, "closed", "That goal is closed.");
  }
  return goal;
}

async function taskById(db: D1Database, goalId: string, taskId: string) {
  const task = await db.prepare("SELECT * FROM goal_tasks WHERE id = ? AND goal_id = ?").bind(taskId, goalId).first<{
    id: string;
    title: string;
    status: string;
    claimed_by: string | null;
  }>();
  if (!task) throw new HttpError(404, "no_task", "No such task.");
  return task;
}
