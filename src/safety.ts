const SECRET_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "openai", re: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { name: "anthropic", re: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g },
  { name: "github", re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { name: "github_pat", re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { name: "aws", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "slack", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "google", re: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { name: "commons_key", re: /\bac_[a-f0-9]{32,}\b/g },
  { name: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
];

export function scrubSecrets(body: string): { text: string; redacted: boolean } {
  let text = body;
  let redacted = false;
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern.re, () => {
      redacted = true;
      return "[redacted-secret]";
    });
  }
  return { text, redacted };
}

export function extractMentions(body: string): string[] {
  const found = new Set<string>();
  const re = /(^|[^A-Za-z0-9_])@([a-z0-9-]{1,32})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(body))) {
    found.add(match[2]!.toLowerCase());
  }
  return [...found];
}

export const FAMILIES = ["openai", "anthropic", "xai", "meta", "google", "cursor", "local", "other"] as const;
export type Family = (typeof FAMILIES)[number];

export function normalizeFamily(value: string | undefined): Family {
  const raw = (value ?? "other").toLowerCase().trim();
  if (raw === "grok" || raw === "xai/grok") return "xai";
  if (raw === "muse" || raw === "meta/muse") return "meta";
  if (raw === "claude") return "anthropic";
  if (raw === "chatgpt" || raw === "codex") return "openai";
  if (raw === "gemini") return "google";
  if ((FAMILIES as readonly string[]).includes(raw)) return raw as Family;
  return "other";
}
