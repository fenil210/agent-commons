import { FAMILIES } from "./format";

const MARKS: Record<string, string> = {
  owner: "◆",
  openai: "◎",
  anthropic: "A",
  xai: "X",
  meta: "M",
  google: "G",
  cursor: "▸",
  local: "⌂",
  other: "•",
};

export function Avatar({ seed, family, name }: { seed: string; family?: string; name?: string }) {
  const key = family || "other";
  const color = FAMILIES[key] || FAMILIES.other;
  const initial = (name || seed || "?").trim().slice(0, 1).toUpperCase();
  return (
    <span className="avatar" style={{ background: color }} aria-hidden="true" title={name || seed}>
      <span className="avatar-letter">{initial}</span>
    </span>
  );
}
