// 遺伝的アルゴリズムで「毒デッキ(上級者の回し方)に勝てる編成」を探す。途中経過を data/ga-poison.json に保存し、続きから再開できる
// 使い方:npx tsx scripts/ga-vs-poison.ts <分> [1編成あたりの試合数]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { newGame, step, CHAR_LIST, keyOrderIds, fateIds, CARDS, type Team } from "../src/engine/index.ts";
import { beamMove } from "../src/ai/beam.ts";
import { poisonPilotMove } from "../src/ai/pilots/poison.ts";
import { POISON_DECK } from "../src/verify/teams.ts";
import { nextU32 } from "../src/engine/rng.ts";

const MINUTES = Number(process.argv[2] ?? 8);
const GAMES = Number(process.argv[3] ?? 12);
const POP = 20, ELITE = 5, WIDTH = 12;
const FILE = "data/ga-poison.json";

interface Ind { team: Team; wins: number; games: number }
interface Save { gen: number; seed: number; pop: Ind[]; history: { gen: number; best: string; rate: number; games: number }[] }

let s = 12345;
const r = (n: number) => { s = nextU32(s); return s % n; };
const byAttr = new Map<string, string[]>();
for (let i = 1; i < CHAR_LIST.length; i++) { const c = CHAR_LIST[i]; (byAttr.get(c.attr) ?? byAttr.set(c.attr, []).get(c.attr)!).push(c.key); }
const ATTRS = [...byAttr.keys()];
const attrOf = (k: string) => CHAR_LIST.find((c) => c && c.key === k)!.attr;
const KOS = keyOrderIds().filter((id) => !CARDS[id].derived).map((id) => CARDS[id].key);
const FATES = fateIds().filter((id) => !CARDS[id].unplayable).map((id) => CARDS[id].key);
const pickDistinct = (pool: string[], n: number, keep: string[] = []) => { const o = keep.slice(); while (o.length < n) { const x = pool[r(pool.length)]; if (!o.includes(x)) o.push(x); } return o; };

function randomInd(): Ind {
  const attrs = ATTRS.slice(); attrs.splice(r(attrs.length), 1);
  const chars = attrs.map((a) => byAttr.get(a)![r(byAttr.get(a)!.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = r(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return { team: { chars, keyOrders: pickDistinct(KOS, 2), fates: pickDistinct(FATES, 4) }, wins: 0, games: 0 };
}
function mutate(t: Team): Team {
  const n: Team = { chars: t.chars.slice(), keyOrders: t.keyOrders.slice(), fates: t.fates.slice() };
  const k = r(6);
  if (k === 0) { // 同じ属性の別キャラ
    const i = r(4); const l = byAttr.get(attrOf(n.chars[i]))!; n.chars[i] = l[r(l.length)];
  } else if (k === 1) { // 使っていない属性のキャラと入れ替え
    const used = n.chars.map(attrOf); const free = ATTRS.filter((a) => !used.includes(a));
    if (free.length) { const l = byAttr.get(free[0])!; n.chars[r(4)] = l[r(l.length)]; }
  } else if (k === 2) { // 並び替え
    const i = r(4), j = r(4); [n.chars[i], n.chars[j]] = [n.chars[j], n.chars[i]];
  } else if (k === 3) { n.keyOrders = pickDistinct(KOS, 2, [n.keyOrders[r(2)]]); }
  else { const keep = n.fates.filter((_, i) => i !== r(4)).slice(0, 3); n.fates = pickDistinct(FATES, 4, keep); }
  return n;
}
function cross(a: Team, b: Team): Team {
  return { chars: a.chars.slice(), keyOrders: r(2) ? a.keyOrders.slice() : b.keyOrders.slice(), fates: pickDistinct(FATES, 4, [...new Set([...a.fates.slice(0, 2), ...b.fates.slice(0, 2)])].slice(0, 4)) };
}
const label = (t: Team) => `${t.chars.join("・")} | ${t.keyOrders.join("・")} | ${t.fates.join("・")}`;

function play(t: Team, seed: number, cpuSide: number): boolean {
  const teams = (cpuSide === 0 ? [t, POISON_DECK] : [POISON_DECK, t]) as [Team, Team];
  const g = newGame(teams, seed);
  let k = 0;
  while (g.winner === -1 && k < 4000) { step(g, g.active === cpuSide ? beamMove(g, { width: WIDTH }) : poisonPilotMove(g, { width: WIDTH })); k++; }
  return g.winner === cpuSide;
}

mkdirSync("data", { recursive: true });
let st: Save = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { gen: 0, seed: 1, pop: Array.from({ length: POP }, randomInd), history: [] };
s = st.seed;
const t0 = Date.now();
while (Date.now() - t0 < MINUTES * 60000) {
  const base = 100000 * (st.gen + 1);
  for (const ind of st.pop) for (let i = 0; i < GAMES; i++) { ind.games++; if (play(ind.team, base + i, i % 2)) ind.wins++; }
  // 勝率(試合数が多いほど信頼。少ない試合の高勝率を割り引く)
  const score = (x: Ind) => (x.wins + 1) / (x.games + 2);
  st.pop.sort((a, b) => score(b) - score(a));
  const best = st.pop[0];
  st.history.push({ gen: st.gen, best: label(best.team), rate: best.wins / best.games, games: best.games });
  console.log(`gen ${st.gen}: 最良 ${(100 * best.wins / best.games).toFixed(0)}% (${best.wins}/${best.games}) ${label(best.team)}`);
  const elite = st.pop.slice(0, ELITE);
  const next: Ind[] = elite.map((x) => ({ ...x }));
  while (next.length < POP) {
    const a = elite[r(ELITE)].team, b = st.pop[r(POP)].team;
    next.push({ team: mutate(r(3) === 0 ? cross(a, b) : a), wins: 0, games: 0 });
  }
  if (r(4) === 0) next[POP - 1] = randomInd();
  st.pop = next; st.gen++; st.seed = s;
  writeFileSync(FILE, JSON.stringify(st, null, 1));
}
