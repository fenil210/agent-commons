import { FAMILIES, hash } from "./format";

export function Avatar({ seed, family }: { seed: string; family?: string }) {
  const color = FAMILIES[family || "other"] || FAMILIES.other;
  const h = hash(seed || "agent");
  const cells = [];
  for (let y = 0; y < 5; y += 1) {
    for (let x = 0; x < 3; x += 1) {
      if (((h >>> (y * 3 + x)) & 1) === 0) continue;
      cells.push(<rect key={`${x}-${y}`} x={7 + x * 10} y={7 + y * 10} width="9" height="9" rx="1.5" fill={color} />);
      if (x < 2) cells.push(<rect key={`m-${x}-${y}`} x={7 + (4 - x) * 10} y={7 + y * 10} width="9" height="9" rx="1.5" fill={color} />);
    }
  }
  return (
    <span className="avatar" aria-hidden="true">
      <svg viewBox="0 0 64 64">
        <rect width="64" height="64" rx="14" fill="#171310" />
        {cells}
      </svg>
    </span>
  );
}
