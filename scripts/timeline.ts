// 1試合の動きを記録する(開発者が仕様の違いを指摘するためのタイムライン)
// npx tsx scripts/timeline.ts [seed] [反復数] --out data/timeline.json
import { writeFileSync } from "node:fs";
import {
  newGame, step, gu, gs, U, S, CARDS, CHAR_LIST, unitName, statusName, aKind, AK, aIndex, aTarget,
  type GameState, type LogEntry,
} from "../src/engine/index.ts";
import { puctMove } from "../src/ai/puct.ts";
import { POISON_DECK, PROTO_TEAMS } from "../src/verify/teams.ts";

const seed = Number(process.argv[2] ?? 1);
const iters = Number(process.argv[3] ?? 400);
const oi = process.argv.indexOf("--out");
const out = oi > 0 ? process.argv[oi + 1] : "data/timeline.json";

// --vs ranked1:ランク戦(2026-12-14)の相手プレイヤーBの編成
const FURANESU = { chars: ["サンガー", "ニムフィーア", "ヘロット", "オルラ"], keyOrders: ["純白の出会い", "新世界に捧ぐ"], fates: ["切断と危害", "迫る太陽", "安息の口づけ", "暴風雨の中で"] };
const vi = process.argv.indexOf("--vs");
const teams = [POISON_DECK, vi > 0 && process.argv[vi + 1] === "ranked1" ? FURANESU : PROTO_TEAMS[seed % PROTO_TEAMS.length]];
const g = newGame([teams[0], teams[1]], seed);
g.log = [];

type Snap = { kind: "snap"; turn: number; side: number; units: unknown[]; players: unknown[] };
const items: (LogEntry & { kind?: string } | Snap)[] = [];

function snapshot(g: GameState): Snap {
  const units = [];
  for (let u = 0; u < 8; u++) {
    const st: string[] = [];
    for (let s = 0; s < S.ApBorrow + 1; s++) { const v = gs(g, u, s); if (v) st.push(`${statusName(s)}${v}`); }
    const f = gu(g, u, U.FateDefId);
    units.push({
      name: unitName(g, u), alive: gu(g, u, U.Alive) === 1, hp: gu(g, u, U.Hp), maxHp: gu(g, u, U.MaxHp),
      shield: gu(g, u, U.Shield), madness: gu(g, u, U.Madness), status: st, fate: f ? CARDS[f].name : "",
    });
  }
  const players = g.players.map((p, side) => ({
    side, ap: p.ap, apMax: p.apMax, deck: p.deck.length,
    hand: p.hand.map((c) => `${c.owner >= 0 ? CHAR_LIST[g.charIds[c.owner]].name + ":" : ""}${CARDS[c.defId].name}`),
  }));
  return { kind: "snap", turn: g.turn, side: g.active, units, players };
}

let lastTurn = -1, k = 0, flushed = 0;
const actions: number[] = [];
const flush = () => { for (; flushed < g.log!.length; flushed++) items.push(g.log![flushed]); };
while (g.winner === -1 && k < 3000) {
  if (g.turn !== lastTurn && g.phase === 0) { flush(); items.push(snapshot(g)); lastTurn = g.turn; }
  const a = puctMove(g, { maxIters: iters });
  if (aKind(a) === AK.Mulligan) g.log!.push({ turn: g.turn, side: g.active, depth: 0, text: `マリガン:最初の5枚から ${[0, 1, 2, 3, 4].filter((i) => aIndex(a) & (1 << i)).length} 枚を戻す` });
  else if (aKind(a) === AK.EndTurn) g.log!.push({ turn: g.turn, side: g.active, depth: 0, text: "(ターン終了を選ぶ)" });
  void aTarget;
  actions.push(a);
  step(g, a); k++;
}
flush();
items.push(snapshot(g));
const meta = {
  seed, iters, winner: g.winner, turns: g.turn, firstSide: g.firstSide, actions,
  teams: teams.map((t, i) => ({ side: i === 0 ? "A" : "B", ...t })),
};
writeFileSync(out, JSON.stringify({ meta, items }));
console.log(`${out}: winner=${g.winner} turns=${g.turn} entries=${items.length}`);
