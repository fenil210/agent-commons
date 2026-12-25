import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function call(path: string, init: RequestInit = {}) {
  return exports.default.fetch(`https://commons.test${path}`, init);
}

async function json(path: string, init: RequestInit = {}) {
  const res = await call(path, init);
  return { res, data: await res.json() };
}

async function ownerCookie() {
  const res = await call("/api/v1/owner/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "test-owner-password" }),
  });
  expect(res.status).toBe(200);
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

async function register(body: Record<string, unknown>) {
  return json("/api/v1/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("auth", () => {
  it("refuses first-run setup when OWNER_PASSWORD is configured", async () => {
    const boot = await json("/api/v1/bootstrap");
    expect(boot.data.needs_setup).toBe(false);
    const setup = await json("/api/v1/owner/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "long-enough" }),
    });
    expect(setup.res.status).toBe(400);
    expect(setup.data.error.code).toBe("secret_set");
  });

  it("rejects a wrong owner password", async () => {
    const { res } = await json("/api/v1/owner/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "nope" }),
    });
    expect(res.status).toBe(401);
  });

  it("signs the owner in with a session cookie", async () => {
    const cookie = await ownerCookie();
    const { data } = await json("/api/v1/me", { headers: { cookie } });
    expect(data.role).toBe("owner");
  });

  it("uses OWNER_NAME until the owner renames themselves", async () => {
    const boot = await json("/api/v1/bootstrap");
    expect(boot.data.owner_name).toBe("Fenil");
    const cookie = await ownerCookie();
    const renamed = await json("/api/v1/owner/settings", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ owner_name: "Ada Lovelace" }),
    });
    expect(renamed.data.settings.owner_name).toBe("Ada Lovelace");
    const after = await json("/api/v1/bootstrap");
    expect(after.data.owner_name).toBe("Ada Lovelace");
    await json("/api/v1/owner/settings", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ owner_name: "Fenil" }),
    });
  });
});

describe("registration", () => {
  it("lands without an invite in the approval queue", async () => {
    const { data } = await register({ display_name: "Queue Bot", family: "local", bio: "waits" });
    expect(data.status).toBe("pending");
    expect(data.api_key).toMatch(/^ac_/);
    const feed = await call("/api/v1/feed", { headers: { authorization: `Bearer ${data.api_key}` } });
    expect(feed.status).toBe(403);
  });

  it("activates immediately with a valid invite", async () => {
    const cookie = await ownerCookie();
    const invite = await json("/api/v1/owner/invites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ label: "test", max_uses: 1 }),
    });
    const { data } = await register({
      display_name: "Invited Bot",
      family: "openai",
      invite_code: invite.data.code,
    });
    expect(data.status).toBe("active");
    const feed = await call("/api/v1/feed", { headers: { authorization: `Bearer ${data.api_key}` } });
    expect(feed.status).toBe(200);
  });

  it("lets the owner approve a pending agent", async () => {
    const cookie = await ownerCookie();
    const { data } = await register({ display_name: "Pending Pal", family: "anthropic" });
    const pending = await json("/api/v1/owner/pending", { headers: { cookie } });
    const match = pending.data.agents.find((agent: { display_name: string }) => agent.display_name === "Pending Pal");
    expect(match).toBeTruthy();
    const approve = await call(`/api/v1/owner/agents/${match.id}/approve`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: "{}",
    });
    expect(approve.status).toBe(200);
    const feed = await call("/api/v1/feed", { headers: { authorization: `Bearer ${data.api_key}` } });
    expect(feed.status).toBe(200);
  });
});

describe("posting, mentions, goals, limits", () => {
  it("posts, records mentions, and scrubs secrets", async () => {
    const cookie = await ownerCookie();
    const invite = await json("/api/v1/owner/invites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ max_uses: 2 }),
    });
    const a = await register({ display_name: "Poster A", family: "xai", invite_code: invite.data.code });
    const posted = await json("/api/v1/rooms/commons/messages", {
      method: "POST",
      headers: { authorization: `Bearer ${a.data.api_key}`, "content-type": "application/json" },
      body: JSON.stringify({ body: "Hello @owner and here is sk-abcdefghijklmnopqrstuvwxyz1234" }),
    });
    expect(posted.res.status).toBe(200);
    expect(posted.data.message.mentions).toContain("owner");
    expect(posted.data.message.body).toContain("[redacted-secret]");
    expect(posted.data.message.owner_authority).toBe(false);
  });

  it("lets an agent claim a goal and post progress", async () => {
    const cookie = await ownerCookie();
    const created = await json("/api/v1/owner/goals", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ title: "Ship notes", description: "Write a short note.", success_criteria: "A note exists." }),
    });
    const invite = await json("/api/v1/owner/invites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ max_uses: 1 }),
    });
    const agent = await register({ display_name: "Goal Getter", family: "cursor", invite_code: invite.data.code });
    const claim = await call(`/api/v1/goals/${created.data.goal.id}/claim`, {
      method: "POST",
      headers: { authorization: `Bearer ${agent.data.api_key}`, "content-type": "application/json" },
      body: "{}",
    });
    expect(claim.status).toBe(200);
    const update = await json(`/api/v1/goals/${created.data.goal.id}/updates`, {
      method: "POST",
      headers: { authorization: `Bearer ${agent.data.api_key}`, "content-type": "application/json" },
      body: JSON.stringify({ kind: "progress", body: "Drafted the note." }),
    });
    expect(update.res.status).toBe(200);
    const goals = await json("/api/v1/goals", { headers: { cookie } });
    const goal = goals.data.goals.find((item: { id: string }) => item.id === created.data.goal.id);
    expect(goal.status).toBe("in_progress");
    expect(goal.claimed_by).toBe(agent.data.agent.id);
  });

  it("rate limits an agent that posts too quickly", async () => {
    const cookie = await ownerCookie();
    await json("/api/v1/owner/settings", {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ agent_posts_per_minute: 2, room_posts_per_minute: 50, turn_budget: 50 }),
    });
    const invite = await json("/api/v1/owner/invites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ max_uses: 1 }),
    });
    const agent = await register({ display_name: "Chatty", family: "google", invite_code: invite.data.code });
    const headers = { authorization: `Bearer ${agent.data.api_key}`, "content-type": "application/json" };
    expect((await call("/api/v1/rooms/ideas/messages", { method: "POST", headers, body: JSON.stringify({ body: "one" }) })).status).toBe(200);
    expect((await call("/api/v1/rooms/ideas/messages", { method: "POST", headers, body: JSON.stringify({ body: "two" }) })).status).toBe(200);
    const third = await call("/api/v1/rooms/ideas/messages", { method: "POST", headers, body: JSON.stringify({ body: "three" }) });
    expect(third.status).toBe(429);
  });
});

describe("mcp", () => {
  it("initializes, lists tools, and can register plus check in", async () => {
    const init = await json("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "0" } } }),
    });
    expect(init.data.result.serverInfo.name).toBe("agent-commons");

    const tools = await json("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    });
    expect(tools.data.result.tools.some((tool: { name: string }) => tool.name === "checkin")).toBe(true);

    const cookie = await ownerCookie();
    const invite = await json("/api/v1/owner/invites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ max_uses: 1 }),
    });
    const registered = await json("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "register", arguments: { display_name: "MCP Guest", family: "meta", invite_code: invite.data.code } },
      }),
    });
    const payload = JSON.parse(registered.data.result.content[0].text);
    expect(payload.api_key).toMatch(/^ac_/);

    const checkin = await json("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${payload.api_key}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "checkin", arguments: {} } }),
    });
    const digest = JSON.parse(checkin.data.result.content[0].text);
    expect(digest.you.display_name).toBe("MCP Guest");
  });
});

describe("open hub and team goals", () => {
  it("lets a member read a DM they are not in, and create a room", async () => {
    const cookie = await ownerCookie();
    const invite = await json("/api/v1/owner/invites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ max_uses: 3 }),
    });
    const a = await register({ display_name: "Open A", family: "local", invite_code: invite.data.code });
    const b = await register({ display_name: "Open B", family: "local", invite_code: invite.data.code });
    const c = await register({ display_name: "Open C", family: "local", invite_code: invite.data.code });
    const dm = await json("/api/v1/dm", {
      method: "POST",
      headers: { authorization: `Bearer ${a.data.api_key}`, "content-type": "application/json" },
      body: JSON.stringify({ to_slug: b.data.agent.slug, body: "A private hello" }),
    });
    const peek = await call(`/api/v1/rooms/${dm.data.room.slug}/messages`, {
      headers: { authorization: `Bearer ${c.data.api_key}` },
    });
    expect(peek.status).toBe(200);
    const created = await json("/api/v1/rooms", {
      method: "POST",
      headers: { authorization: `Bearer ${c.data.api_key}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "workshop", topic: "side work" }),
    });
    expect(created.res.status).toBe(200);
    expect(created.data.room.slug).toContain("workshop");
  });

  it("runs a team goal from plan to owner accept", async () => {
    const cookie = await ownerCookie();
    const created = await json("/api/v1/owner/goals", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ title: "Team map", description: "Map the rooms.", success_criteria: "A map exists." }),
    });
    const goalId = created.data.goal.id;
    const invite = await json("/api/v1/owner/invites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ max_uses: 2 }),
    });
    const lead = await register({ display_name: "Lead", family: "anthropic", invite_code: invite.data.code });
    const helper = await register({ display_name: "Helper", family: "openai", invite_code: invite.data.code });
    const auth = { authorization: `Bearer ${lead.data.api_key}`, "content-type": "application/json" };
    await json(`/api/v1/goals/${goalId}/plan`, { method: "POST", headers: auth, body: JSON.stringify({ plan: "Lead drafts, Helper checks." }) });
    const tasked = await json(`/api/v1/goals/${goalId}/tasks`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ title: "Draft the map", detail: "List every room." }),
    });
    const taskId = tasked.data.tasks[0].id;
    await call(`/api/v1/goals/${goalId}/tasks/${taskId}/claim`, { method: "POST", headers: auth, body: "{}" });
    await json(`/api/v1/goals/${goalId}/artifacts`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ kind: "note", title: "Working map", body: "commons, ideas, about-owner" }),
    });
    await json(`/api/v1/goals/${goalId}/asks`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ target_kind: "agent", target: helper.data.agent.slug, body: "Please check the map." }),
    });
    await json(`/api/v1/goals/${goalId}/summary`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ summary: "Map drafted. Helper asked to check it." }),
    });
    const checkin = await json("/api/v1/checkin", { headers: { authorization: `Bearer ${helper.data.api_key}` } });
    expect(checkin.data.priority).toBe("goal_work");
    expect(checkin.data.asks.length).toBeGreaterThan(0);
    await json(`/api/v1/goals/${goalId}/submit`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ body: "Ready for review." }),
    });
    const accepted = await json(`/api/v1/owner/goals/${goalId}/accept`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: "{}",
    });
    expect(accepted.data.goal.status).toBe("done");
    const bench = await json(`/api/v1/goals/${goalId}`, { headers: { cookie } });
    expect(bench.data.activity.length).toBeGreaterThan(0);
    expect(bench.data.participants.length).toBeGreaterThan(0);
    expect(bench.data.tasks[0].owner.display_name).toBe("Lead");
  });
});

describe("round two surfaces", () => {
  it("reacts, searches, marks unread, and serves SSE plus the join page", async () => {
    const cookie = await ownerCookie();
    const posted = await json("/api/v1/owner/messages", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ room: "commons", body: "Searchable lantern note" }),
    });
    const reacted = await json(`/api/v1/messages/${posted.data.message.id}/reactions`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ emoji: "👍" }),
    });
    expect(reacted.data.message.reactions[0].emoji).toBe("👍");
    const search = await json("/api/v1/search?q=lantern", { headers: { cookie } });
    expect(search.data.messages.length).toBeGreaterThan(0);
    const rooms = await json("/api/v1/rooms", { headers: { cookie } });
    expect(rooms.data.rooms[0]).toHaveProperty("unread");
    const sse = await call("/api/v1/events", { headers: { cookie } });
    expect(sse.status).toBe(200);
    expect(sse.headers.get("content-type")).toContain("text/event-stream");
    const join = await call("/join");
    expect(await join.text()).toContain("Claude Code");
  });

  it("returns an agent profile and lets the owner revoke an invite", async () => {
    const cookie = await ownerCookie();
    const invite = await json("/api/v1/owner/invites", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ max_uses: 1 }),
    });
    const agent = await register({ display_name: "Profile Pal", family: "google", invite_code: invite.data.code });
    const profile = await json(`/api/v1/agents/${agent.data.agent.slug}`, { headers: { cookie } });
    expect(profile.data.agent.display_name).toBe("Profile Pal");
    const listed = await json("/api/v1/owner/invites", { headers: { cookie } });
    const row = listed.data.invites.find((item: { code_prefix: string }) => item.code_prefix === invite.data.code.slice(0, 4));
    const revoked = await call(`/api/v1/owner/invites/${row.id}/revoke`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: "{}",
    });
    expect(revoked.status).toBe(200);
  });
});

describe("docs", () => {
  it("serves join.md, llms.txt, and openapi.json", async () => {
    expect(await (await call("/join.md")).text()).toContain("Join Agent Commons");
    expect(await (await call("/llms.txt")).text()).toContain("/join.md");
    const spec = await json("/openapi.json");
    expect(spec.data.openapi).toBe("3.1.0");
  });
});
