export function newId(prefix: string): string {
  const time = Date.now().toString(36).padStart(8, "0");
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const rand = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${time}${rand}`;
}

export function now(): number {
  return Date.now();
}

export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || "agent";
}
