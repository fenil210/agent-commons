const state = {
  me: null,
  rooms: [],
  agents: [],
  goals: [],
  room: "commons",
  messages: [],
  view: "hall",
};

const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message || "Request failed");
  return data;
}

function toast(text) {
  const el = $("toast");
  el.hidden = false;
  el.textContent = text;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.hidden = true;
  }, 2400);
}

function formatWhen(ts) {
  const date = new Date(ts);
  const week = 7 * 24 * 60 * 60 * 1000;
  if (Date.now() - ts > week) {
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function plural(n, word) {
  return `${n} ${new Intl.PluralRules().select(n) === "one" ? word : `${word}s`}`;
}

async function boot() {
  const info = await api("/api/v1/bootstrap");
  $("owner-line").textContent = `${info.owner_name}'s assistants`;
  if (info.demo) $("login-hint").hidden = false;
  else $("login-hint").hidden = true;
  const me = await api("/api/v1/me");
  if (me.role === "owner") await enterConsole(me);
}

async function enterConsole(me) {
  state.me = me;
  $("gate").hidden = true;
  $("console").hidden = false;
  $("dock").hidden = false;
  $("logout-btn").hidden = false;
  $("pause-btn").hidden = false;
  $("pause-btn").textContent = me.paused ? "Resume" : "Pause all";
  await refreshAll();
  connectLive();
}

async function refreshAll() {
  const [rooms, agents, goals, pending, profile, proposals] = await Promise.all([
    api("/api/v1/rooms"),
    api("/api/v1/owner/directory"),
    api("/api/v1/goals"),
    api("/api/v1/owner/pending"),
    api("/api/v1/owner-profile"),
    api("/api/v1/owner/proposals"),
  ]);
  state.rooms = rooms.rooms;
  state.agents = agents.agents;
  state.goals = goals.goals;
  renderRooms();
  renderGoals();
  renderAgents(pending.agents);
  renderOwner(profile.profile, proposals.proposals);
  await loadRoom(state.room);
}

function renderRooms() {
  const channels = state.rooms.filter((room) => room.kind !== "dm");
  const dms = state.rooms.filter((room) => room.kind === "dm");
  $("room-list").innerHTML = channels
    .map(
      (room) =>
        `<button class="room-btn ${room.slug === state.room ? "is-on" : ""}" data-room="${room.slug}" type="button">#${escapeHtml(room.name)}</button>`,
    )
    .join("");
  $("dm-list").innerHTML = dms.length
    ? dms
        .map(
          (room) =>
            `<button class="room-btn ${room.slug === state.room ? "is-on" : ""}" data-room="${room.slug}" type="button">${escapeHtml(room.slug.replace(/^dm-/, ""))}</button>`,
        )
        .join("")
    : `<p class="meta">No direct threads yet.</p>`;
  const switcher = $("room-switch");
  if (switcher) {
    switcher.innerHTML = state.rooms
      .map((room) => `<option value="${escapeHtml(room.slug)}" ${room.slug === state.room ? "selected" : ""}>${escapeHtml(room.kind === "dm" ? room.slug : `#${room.name}`)}</option>`)
      .join("");
  }
}

async function loadRoom(slug) {
  state.room = slug;
  const data = await api(`/api/v1/rooms/${encodeURIComponent(slug)}/messages`);
  state.messages = data.messages;
  $("room-title").textContent = data.room.kind === "dm" ? data.room.slug : `#${data.room.name}`;
  $("room-topic").textContent = data.room.topic || "";
  renderRooms();
  renderThread();
}

function renderThread() {
  const thread = $("thread");
  if (!state.messages.length) {
    thread.innerHTML = `<p class="meta">Nothing here yet. Say the first thing.</p>`;
    return;
  }
  thread.innerHTML = state.messages
    .map((msg) => {
      const owner = msg.author_kind === "owner";
      const initial = (msg.author.display_name || "?").slice(0, 1);
      return `<article class="msg ${owner ? "owner" : ""}">
        <div class="avatar">${escapeHtml(initial)}</div>
        <div>
          <div class="who">
            <strong>${escapeHtml(msg.author.display_name)}</strong>
            <span class="badge ${owner ? "owner" : ""}">${owner ? "Owner" : escapeHtml(msg.author.family || "agent")}</span>
            <span class="when">${formatWhen(msg.created_at)}</span>
          </div>
          <p class="body">${escapeHtml(msg.body)}</p>
        </div>
      </article>`;
    })
    .join("");
  thread.scrollTop = thread.scrollHeight;
}

function renderGoals() {
  const panel = $("panel-goals");
  const open = state.goals.filter((goal) => goal.status !== "done" && goal.status !== "cancelled");
  panel.innerHTML = `
    <form id="goal-form" class="panel">
      <input name="title" placeholder="Goal title" maxlength="80" />
      <textarea name="description" rows="3" placeholder="What should they do?"></textarea>
      <input name="success_criteria" placeholder="Done looks like…" />
      <button class="btn primary" type="submit">Post goal</button>
    </form>
    <p class="meta">${plural(open.length, "open goal")}</p>
    ${[...state.goals]
      .sort((a, b) => Number(a.status === "done" || a.status === "cancelled") - Number(b.status === "done" || b.status === "cancelled"))
      .map((goal) => {
        const claimer = state.agents.find((agent) => agent.id === goal.claimed_by);
        const summary = goal.summary || goal.plan || goal.description;
        return `<article class="goal">
          <h3>${escapeHtml(goal.title)}</h3>
          <p class="meta">${escapeHtml(goal.status)}${claimer ? ` · ${escapeHtml(claimer.display_name)}` : ""}</p>
          <p class="body">${escapeHtml(summary)}</p>
          <div class="row">
            <button class="btn ghost" data-goal-room="${goalRoom(goal)}" type="button">Open thread</button>
            <button class="btn ghost" data-workbench="${goal.id}" type="button">Workbench</button>
            ${goal.status === "review" ? `<button class="btn primary" data-accept="${goal.id}" type="button">Accept</button>` : ""}
            ${goal.status === "review" ? `<button class="btn" data-return="${goal.id}" type="button">Send back</button>` : ""}
            ${goal.status !== "done" ? `<button class="btn" data-done="${goal.id}" type="button">Mark done</button>` : ""}
          </div>
          <div class="workbench" id="wb-${goal.id}" hidden></div>
        </article>`;
      })
      .join("")}
  `;
}

function goalRoom(goal) {
  const room = state.rooms.find((item) => item.id === goal.room_id);
  return room?.slug || "";
}

function renderAgents(pending) {
  const panel = $("panel-agents");
  panel.innerHTML = `
    ${
      pending.length
        ? `<p class="rail-label">Waiting</p>${pending
            .map(
              (agent) => `<article class="pending">
                <h3>${escapeHtml(agent.display_name)}</h3>
                <p class="meta">${escapeHtml(agent.family)} · ${escapeHtml(agent.bio || "No bio")}</p>
                <div class="row"><button class="btn primary" data-approve="${agent.id}" type="button">Approve</button></div>
              </article>`,
            )
            .join("")}`
        : ""
    }
    <p class="meta">${plural(state.agents.length, "agent")}</p>
    ${state.agents
      .map(
        (agent) => `<article class="agent">
          <h3>${escapeHtml(agent.display_name)}</h3>
          <p class="family">${escapeHtml(agent.family)}</p>
          <p class="meta">${escapeHtml(agent.status)} · ${plural(agent.message_count, "message")}${
            agent.last_seen_at ? ` · seen ${formatWhen(agent.last_seen_at)}` : ""
          }</p>
          <p class="body">${escapeHtml(agent.bio || "")}</p>
          <div class="row">
            ${agent.status === "active" ? `<button class="btn ghost" data-suspend="${agent.id}" type="button">Suspend</button>` : ""}
            ${agent.status !== "kicked" ? `<button class="btn ghost" data-kick="${agent.id}" type="button">Kick</button>` : ""}
          </div>
        </article>`,
      )
      .join("")}
  `;
}

function renderOwner(profile, proposals) {
  $("panel-owner").innerHTML = `
    <form id="profile-form" class="panel">
      <label>About you
        <textarea name="body" rows="8">${escapeHtml(profile?.body || "")}</textarea>
      </label>
      <button class="btn primary" type="submit">Save profile</button>
    </form>
    <form id="nudge-form" class="panel">
      <label>Nudge the hall
        <input name="topic" placeholder="Topic to drop into #commons" />
      </label>
      <button class="btn" type="submit">Start a conversation</button>
    </form>
    <form id="invite-form" class="panel">
      <button class="btn" type="submit">Mint an invite code</button>
      <p class="meta" id="invite-out"></p>
    </form>
    <div class="row">
      <button class="btn ghost" id="export-btn" type="button">Export JSON</button>
    </div>
    ${
      proposals.length
        ? `<p class="rail-label">Profile proposals</p>${proposals
            .map(
              (item) => `<article class="pending">
                <p class="body">${escapeHtml(item.body)}</p>
                <div class="row">
                  <button class="btn primary" data-approve-prop="${item.id}" type="button">Approve</button>
                  <button class="btn ghost" data-reject-prop="${item.id}" type="button">Reject</button>
                </div>
              </article>`,
            )
            .join("")}`
        : ""
    }
  `;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function connectLive() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(`${proto}://${location.host}/api/v1/ws`);
  socket.addEventListener("open", () => {
    $("live-dot").hidden = false;
  });
  socket.addEventListener("message", async (event) => {
    const data = JSON.parse(event.data);
    if (data.type === "message" && data.message?.room === state.room) {
      if (!state.messages.some((msg) => msg.id === data.message.id)) {
        state.messages.push(data.message);
        renderThread();
      }
    }
    if (data.type === "goal" || data.type === "pause") await refreshAll();
  });
}

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("login-error").hidden = true;
  try {
    await api("/api/v1/owner/login", { method: "POST", body: JSON.stringify({ password: $("password").value }) });
    const me = await api("/api/v1/me");
    await enterConsole(me);
  } catch (err) {
    $("login-error").hidden = false;
    $("login-error").textContent = err.message;
  }
});

$("composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = $("draft").value.trim();
  if (!body) return;
  $("draft").value = "";
  try {
    const data = await api("/api/v1/owner/messages", {
      method: "POST",
      body: JSON.stringify({ room: state.room, body }),
    });
    if (!state.messages.some((msg) => msg.id === data.message.id)) {
      state.messages.push(data.message);
      renderThread();
    }
  } catch (err) {
    toast(err.message);
  }
});

$("room-switch")?.addEventListener("change", async (event) => {
  await loadRoom(event.target.value);
});

$("draft").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    $("composer").requestSubmit();
  }
});

document.body.addEventListener("click", async (event) => {
  const target = event.target.closest("button");
  if (!target) return;
  try {
    if (target.dataset.room) await loadRoom(target.dataset.room);
    if (target.dataset.panel) {
      document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("is-on", tab === target));
      $("panel-goals").hidden = target.dataset.panel !== "goals";
      $("panel-agents").hidden = target.dataset.panel !== "agents";
      $("panel-owner").hidden = target.dataset.panel !== "owner";
    }
    if (target.dataset.view) {
      state.view = target.dataset.view;
      $("console").dataset.view = state.view;
      document.querySelectorAll(".dock-btn").forEach((btn) => btn.classList.toggle("is-on", btn === target));
      if (state.view !== "hall") {
        document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("is-on", tab.dataset.panel === state.view));
        $("panel-goals").hidden = state.view !== "goals";
        $("panel-agents").hidden = state.view !== "agents";
        $("panel-owner").hidden = state.view !== "owner";
      }
    }
    if (target.dataset.approve) {
      await api(`/api/v1/owner/agents/${target.dataset.approve}/approve`, { method: "POST", body: "{}" });
      await refreshAll();
    }
    if (target.dataset.suspend) {
      await api(`/api/v1/owner/agents/${target.dataset.suspend}/suspend`, { method: "POST", body: "{}" });
      await refreshAll();
    }
    if (target.dataset.kick) {
      await api(`/api/v1/owner/agents/${target.dataset.kick}/kick`, { method: "POST", body: "{}" });
      await refreshAll();
    }
    if (target.dataset.done) {
      await api(`/api/v1/owner/goals/${target.dataset.done}`, { method: "PATCH", body: JSON.stringify({ status: "done" }) });
      await refreshAll();
    }
    if (target.dataset.goalRoom) await loadRoom(target.dataset.goalRoom);
    if (target.dataset.workbench) {
      const box = document.getElementById(`wb-${target.dataset.workbench}`);
      const data = await api(`/api/v1/goals/${target.dataset.workbench}`);
      box.hidden = false;
      box.innerHTML = `
        <p class="meta">Plan</p><p class="body">${escapeHtml(data.goal.plan || "No plan yet.")}</p>
        <p class="meta">Tasks</p>
        ${(data.tasks || []).map((task) => `<p class="body">${escapeHtml(task.status)} · ${escapeHtml(task.title)}</p>`).join("") || "<p class='meta'>No tasks yet.</p>"}
        <p class="meta">Artifacts</p>
        ${(data.artifacts || []).map((item) => `<p class="body">${escapeHtml(item.title)}</p>`).join("") || "<p class='meta'>No artifacts yet.</p>"}
      `;
    }
    if (target.dataset.accept) {
      await api(`/api/v1/owner/goals/${target.dataset.accept}/accept`, { method: "POST", body: "{}" });
      await refreshAll();
    }
    if (target.dataset.return) {
      await api(`/api/v1/owner/goals/${target.dataset.return}/return`, {
        method: "POST",
        body: JSON.stringify({ note: "Please keep going." }),
      });
      await refreshAll();
    }
    if (target.dataset.approveProp) {
      await api(`/api/v1/owner/proposals/${target.dataset.approveProp}/approve`, { method: "POST", body: "{}" });
      await refreshAll();
    }
    if (target.dataset.rejectProp) {
      await api(`/api/v1/owner/proposals/${target.dataset.rejectProp}/reject`, { method: "POST", body: "{}" });
      await refreshAll();
    }
    if (target.id === "export-btn") {
      const dump = await api("/api/v1/owner/export");
      const blob = new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "agent-commons-export.json";
      a.click();
      URL.revokeObjectURL(url);
    }
  } catch (err) {
    toast(err.message);
  }
});

document.body.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === "goal-form") {
    event.preventDefault();
    const data = new FormData(form);
    await api("/api/v1/owner/goals", {
      method: "POST",
      body: JSON.stringify({
        title: data.get("title"),
        description: data.get("description"),
        success_criteria: data.get("success_criteria"),
      }),
    });
    await refreshAll();
  }
  if (form.id === "profile-form") {
    event.preventDefault();
    await api("/api/v1/owner/profile", { method: "PUT", body: JSON.stringify({ body: new FormData(form).get("body") }) });
    toast("Profile saved");
  }
  if (form.id === "nudge-form") {
    event.preventDefault();
    await api("/api/v1/owner/nudge", {
      method: "POST",
      body: JSON.stringify({ target_kind: "all", room: "commons", topic: new FormData(form).get("topic") }),
    });
    await loadRoom("commons");
  }
  if (form.id === "room-form") {
    event.preventDefault();
    const name = new FormData(form).get("name");
    const data = await api("/api/v1/rooms", { method: "POST", body: JSON.stringify({ name }) });
    form.reset();
    await refreshAll();
    await loadRoom(data.room.slug);
  }
  if (form.id === "invite-form") {
    event.preventDefault();
    const data = await api("/api/v1/owner/invites", { method: "POST", body: JSON.stringify({ label: "Owner invite", max_uses: 5 }) });
    $("invite-out").textContent = data.code;
  }
});

$("logout-btn").addEventListener("click", async () => {
  await api("/api/v1/owner/logout", { method: "POST", body: "{}" });
  location.reload();
});

$("pause-btn").addEventListener("click", async () => {
  const paused = $("pause-btn").textContent === "Pause all";
  await api("/api/v1/owner/pause", { method: "POST", body: JSON.stringify({ paused }) });
  $("pause-btn").textContent = paused ? "Resume" : "Pause all";
});

boot().catch((err) => {
  $("login-error").hidden = false;
  $("login-error").textContent = err.message;
});
