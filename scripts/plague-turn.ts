// 毒の蔓延は何ターン目まで打つ価値があるか(開発者 2026-12-16 12:39「損益分岐点は2〜3の間。4ターン目以降はほとんどの場合打たない方が強い」)
// 開発者の毒デッキ 対 環境デッキ9つ+A さんの編成。自分の T ターン目の始めに毒の蔓延を打てる盤面で分けて、
//   A=そのターンの最初に毒の蔓延を打つ / B=そのターンは毒の蔓延を使えない(手札に残る) を、同じ盤面・同じ決定化前の状態から CPU どうしで最後まで戦わせる
// npx tsx scripts/plague-turn.ts --out <jsonl> --start N --max n --ms 100  /  まとめ:npx tsx scripts/plague-turn.ts judge <jsonl>
import { appendFileSync, readFileSync } from "node:fs";
import { newGame, step, legalActions, cloneGame, aKind, aIndex, AK, CARDS, type GameState, type Team } from "../src/engine/index.ts";
import { createCpu } from "../src/ai/cpu.ts";
import { META_DECKS, POISON_DECK } from "../src/verify/teams.ts";
import { OPP2 } from "./scenes-20261216.ts";
const opt = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const OPPS: [string, Team][] = [...Object.entries(META_DECKS), ["A さんの編成", OPP2]];
const KEY = "ニムフィーア/4", TURNS = [2, 3, 4, 5];
interface Rec { p: number; t: number; opp: string; first: number; r: [number, number]; len: [number, number] }
const findPlay = (g: GameState) => legalActions(g).find((x) => aKind(x) === AK.PlayCard && CARDS[g.players[0].hand[aIndex(x)].defId].key === KEY);

function finish(g: GameState, ms: number, ban: boolean): [number, number] {
  const bots = [createCpu({ timeMs: ms }), createCpu({ timeMs: ms })], p = g.players[0], turn = g.turn;
  const stash = ban ? p.hand.filter((c) => CARDS[c.defId].key === KEY) : [];
  if (ban) p.hand = p.hand.filter((c) => CARDS[c.defId].key !== KEY);
  for (let k = 0; g.winner === -1 && k < 3000; k++) {
    const a = bots[g.active](g);
    if (stash.length && g.turn === turn && aKind(a) === AK.EndTurn) { p.hand.push(...stash); stash.length = 0; }
    step(g, a);
  }
  return [g.winner === 0 ? 1 : g.winner === 1 ? 0 : 0.5, g.round];
}

if (process.argv[2] === "judge") {
  const R = readFileSync(process.argv[3], "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Rec), z = Number(opt("--z", "2.50"));
  const show = (name: string, q: Rec[]) => { if (!q.length) return; const n = q.length, a = q.reduce((s, x) => s + x.r[0], 0) / n, b = q.reduce((s, x) => s + x.r[1], 0) / n, d = a - b;
    const sd = Math.sqrt(q.reduce((s, x) => s + (x.r[0] - x.r[1] - d) ** 2, 0) / n);
    console.log(`${name}:${n}組 打つ ${(100 * a).toFixed(1)}% 打たない ${(100 * b).toFixed(1)}% 差 ${(100 * d).toFixed(1)} ±${(100 * z * sd / Math.sqrt(n)).toFixed(1)}`); };
  for (const t of TURNS) show(`${t}ターン目`, R.filter((x) => x.t === t));
  console.log("-- 参考:相手ごと"); for (const [o] of OPPS) for (const t of TURNS) show(`${o} ${t}ターン目`, R.filter((x) => x.opp === o && x.t === t));
  // 開発者 12:41:短期戦=ヘロリッツのように、早く決めないと負ける相手。薔薇ヘロを同じ組に入れるのは Claude の推測
  console.log("-- 組ごと"); const G: [string, string[]][] = [["短期戦(ヘロリッツ)", ["ヘロリッツ"]], ["短期戦+薔薇ヘロ", ["ヘロリッツ", "薔薇ヘロ"]], ["全体のデバフ解除あり(ハシュバドル・シャッフルハムリン)", ["ハシュバドル", "シャッフルハムリン"]], ["それ以外", OPPS.map((x) => x[0]).filter((x) => !["ヘロリッツ", "薔薇ヘロ", "ハシュバドル", "シャッフルハムリン"].includes(x))]];
  for (const [n, os] of G) for (const t of TURNS) show(`${n} ${t}ターン目`, R.filter((x) => x.t === t && os.includes(x.opp)));
} else {
  const st = Number(opt("--start", "0")), n = Number(opt("--max", "10")), ms = Number(opt("--ms", "100"));
  for (let p = st; p < st + n; p++) {
    const t = TURNS[p % 4], [opp, team] = OPPS[Math.floor(p / 4) % OPPS.length], first = (Math.floor(p / 40) % 2) as 0 | 1;
    let base: GameState | null = null;
    for (let tr = 0; tr < 200 && !base; tr++) {
      const g = newGame([POISON_DECK, team], 7919 * (p + 1) + 104729 * tr, first), bots = [createCpu({ timeMs: 15 }), createCpu({ timeMs: 15 })];
      for (let k = 0; g.winner === -1 && k < 1500; k++) {
        if (g.phase === 0 && g.active === 0 && g.players[0].turnsTaken >= t) { if (g.players[0].turnsTaken === t && findPlay(g) !== undefined) base = cloneGame(g); break; }
        step(g, bots[g.active](g));
      }
    }
    if (!base) { console.log("作れない", p, t, opp); continue; }
    const a = cloneGame(base); step(a, findPlay(a)!);
    const ra = finish(a, ms, false), rb = finish(cloneGame(base), ms, true);
    appendFileSync(opt("--out", "/tmp/plague.jsonl"), JSON.stringify({ p, t, opp, first, r: [ra[0], rb[0]], len: [ra[1], rb[1]] } satisfies Rec) + "\n"); console.log(p, t, opp, ra.join("/"), rb.join("/"));
  }
}
