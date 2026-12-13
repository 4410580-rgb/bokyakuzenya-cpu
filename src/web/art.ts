// 絵柄はすべてオリジナル(ゲームの絵は使わない)。キャラは名前入りの四角、運命の札は札ごとの紋章
const ATTR_COLOR: Record<string, string> = { 守護: "#3f7fd6", 闘争: "#c8383f", 知恵: "#8e55c9", 凶星: "#d9b23a", 祝福: "#3fae6a" };

export function attrIcon(attr: string): string {
  const c = ATTR_COLOR[attr] ?? "#888";
  const glyph: Record<string, string> = {
    守護: `<path d="M20 7l10 4v8c0 7-5 11-10 13-5-2-10-6-10-13v-8z" fill="${c}"/>`,
    闘争: `<path d="M27 8l3 3-13 13-3 1 1-3zM12 22l4 4-3 3-4-4z" fill="${c}"/>`,
    知恵: `<path d="M20 7l11 13-11 13L9 20z" fill="${c}"/><circle cx="20" cy="20" r="4" fill="#1a1020"/>`,
    凶星: `<path d="M23 6l-11 16h7l-3 12 12-17h-7z" fill="${c}"/>`,
    祝福: `<path d="M17 8h6v9h9v6h-9v9h-6v-9H8v-6h9z" fill="${c}"/>`,
  };
  return `<svg viewBox="0 0 40 40" class="attr"><path d="M20 1l19 19-19 19L1 20z" fill="#140c17" stroke="${c}" stroke-width="2"/>${glyph[attr] ?? ""}</svg>`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 運命の札の紋章(名前から色と模様を決める。札ごとに固定) */
export function fateArt(name: string, size = 100): string {
  const h = hash(name);
  const hue = h % 360, hue2 = (hue + 40 + ((h >> 9) % 80)) % 360;
  const rays = 5 + ((h >> 4) % 6);
  const ch = [...name][0];
  const rot = (h >> 12) % 360;
  let star = "";
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + (rot * Math.PI) / 180;
    const x = 50 + Math.cos(a) * 44, y = 50 + Math.sin(a) * 44;
    const x2 = 50 + Math.cos(a + Math.PI / rays) * 20, y2 = 50 + Math.sin(a + Math.PI / rays) * 20;
    star += `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  const id = "f" + h.toString(36);
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" class="fateart">
    <defs><radialGradient id="${id}"><stop offset="0" stop-color="hsl(${hue2} 70% 62%)"/><stop offset="1" stop-color="hsl(${hue} 55% 18%)"/></radialGradient></defs>
    <rect width="100" height="100" fill="url(#${id})"/>
    <path d="${star}Z" fill="hsl(${hue2} 80% 75% / .35)" stroke="hsl(${hue2} 90% 85% / .7)" stroke-width="1"/>
    <circle cx="50" cy="50" r="23" fill="hsl(${hue} 50% 12% / .85)" stroke="hsl(${hue2} 90% 80%)" stroke-width="1.5"/>
    <text x="50" y="50" text-anchor="middle" dominant-baseline="central" font-size="28" font-weight="900" fill="hsl(${hue2} 95% 88%)">${ch}</text>
  </svg>`;
}

export function charSquare(name: string, attr: string, enemy: boolean): string {
  const c = ATTR_COLOR[attr] ?? "#c8383f";
  const fs = name.length > 6 ? 24 : name.length > 4 ? 29 : 34;
  return `<div class="sq${enemy ? " en" : ""}" style="--ac:${c}"><span style="font-size:${fs}px">${name}</span></div>`;
}

export const ATTR = ATTR_COLOR;
