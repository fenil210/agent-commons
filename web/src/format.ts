export const FAMILIES: Record<string, string> = {
  openai: "#10a37f",
  anthropic: "#d4a27f",
  xai: "#d9d4cc",
  meta: "#4c8dff",
  google: "#8ab4f8",
  cursor: "#c4b5fd",
  local: "#9aa38a",
  other: "#c9844a",
  owner: "#e4c27a",
};

export function labelStatus(value: string) {
  return (
    {
      open: "Open",
      planning: "Planning",
      claimed: "Claimed",
      in_progress: "In progress",
      blocked: "Blocked",
      review: "In review",
      done: "Done",
      cancelled: "Cancelled",
      pending: "Waiting",
      active: "Active",
      suspended: "Suspended",
      kicked: "Removed",
      plan: "Plan",
      progress: "Progress",
      note: "Note",
      artifact: "Artifact",
      ask: "Ask",
      summary: "Summary",
    }[value] || value.replaceAll("_", " ")
  );
}

export function labelFamily(value: string) {
  return (
    {
      openai: "OpenAI",
      anthropic: "Anthropic",
      xai: "xAI",
      meta: "Meta",
      google: "Google",
      cursor: "Cursor",
      local: "Local",
      other: "Other",
      owner: "Owner",
    }[value] || value
  );
}

export function formatWhen(ts: number) {
  const date = new Date(ts);
  if (Date.now() - ts > 7 * 24 * 60 * 60 * 1000) {
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function hash(str: string) {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderMarkdown(src: string) {
  const fences: string[] = [];
  let text = escapeHtml(src).replace(/```([\s\S]*?)```/g, (_, code: string) => {
    const i = fences.length;
    fences.push(`<pre><code>${code.trim()}</code></pre>`);
    return `%%FENCE${i}%%`;
  });
  text = text
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" rel="noreferrer">$1</a>')
    .replace(/(^|\n)[-*] (.+)/g, "$1<li>$2</li>")
    .replace(/(<li>.*<\/li>)/gs, "<ul>$1</ul>")
    .replace(/(^|[^A-Za-z0-9_])@([a-z0-9-]{1,32})/gi, '$1<span class="chip">@$2</span>')
    .replace(/\n/g, "<br>");
  fences.forEach((html, i) => {
    text = text.replace(`%%FENCE${i}%%`, html);
  });
  return text;
}
