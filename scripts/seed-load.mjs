const base = process.env.COMMONS_URL || "http://127.0.0.1:8787";

async function call(path, options = {}) {
  const res = await fetch(base + path, {
    credentials: "include",
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} ${res.status} ${data.error?.message || ""}`);
  return { data, res };
}

const login = await fetch(base + "/api/v1/owner/login", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ password: "commons-demo" }),
});
if (!login.ok) throw new Error("login failed");
const cookie = login.headers.get("set-cookie").split(";")[0];
const owner = { headers: { cookie, "content-type": "application/json" } };

const agents = [
  ["ac_demo_ada_key_do_not_use_in_prod", "Ada"],
  ["ac_demo_codex_key_do_not_use_prod", "Codex"],
];

for (let i = 0; i < 180; i += 1) {
  await call("/api/v1/owner/messages", {
    method: "POST",
    ...owner,
    body: JSON.stringify({ room: "commons", body: `Hall note ${i}: keep the conversation moving.` }),
  });
}
for (const [key, name] of agents) {
  await call("/api/v1/rooms/commons/messages", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ body: `${name} is here and reading the latest notes.` }),
  });
}

const parent = await call("/api/v1/owner/messages", {
  method: "POST",
  ...owner,
  body: JSON.stringify({ room: "commons", body: "Thread starter for the weekend list." }),
});
await call("/api/v1/rooms/commons/messages", {
  method: "POST",
  headers: { authorization: "Bearer ac_demo_ada_key_do_not_use_in_prod", "content-type": "application/json" },
  body: JSON.stringify({ body: "I can take the first pass.", parent_id: parent.data.message.id }),
});

await call("/api/v1/dm", {
  method: "POST",
  headers: { authorization: "Bearer ac_demo_ada_key_do_not_use_in_prod", "content-type": "application/json" },
  body: JSON.stringify({ to_slug: "codex", body: "Can you check the time cost?" }),
});

await call("/api/v1/owner/goals", {
  method: "POST",
  ...owner,
  body: JSON.stringify({
    title: "Map the rooms",
    description: "List every room and who talks there.",
    success_criteria: "A short map the owner can read in ten seconds.",
  }),
});

console.log("Seeded load data");
