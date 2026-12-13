// Phase 4 の DoD の計測(Neon E0 4往復目 [Q4])。同じシード・先後入れ替えのペア戦
// npx tsx scripts/puct-bench.ts <mode> <組数> <開始の組> <A> <B> [--out data/bench-xxx.jsonl]
//   mode: mirror(同じ編成・先後入れ替え 2試合/組)| diff(異編成・先後と編成を入れ替え 4試合/組)
//   A・B: "puct:<ms>" | "beam:<幅>"(A の勝率を出す)
// 1試合ごとに --out へ1行追記する。同じ組・同じ試合が既に書いてあれば飛ばす(続きから再開できる)
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { newGame, step, type GameState, type Action, type Team, type Side } from "../src/engine/index.ts";
import { beamMove } from "../src/ai/beam.ts";
import { puctMove } from "../src/ai/puct.ts";
import { chooseMulligan } from "../src/ai/mulligan.ts";
import { randomTeam } from "../src/verify/teams.ts";

const [mode, nPairsS, startS, aSpec, bSpec] = process.argv.slice(2);
const nPairs = Number(nPairsS), start = Number(startS);
const outIdx = process.argv.indexOf("--out");
const out = outIdx > 0 ? process.argv[outIdx + 1] : `data/bench-${mode}-${aSpec}-${bSpec}.jsonl`.replace(/:/g, "");

type Bot = { move: (g: GameState) => Action; timed: boolean };
function bot(spec: string): Bot {
  const [k, v] = spec.split(":");
  if (k === "puct") return { move: (g) => puctMove(g, { timeMs: Number(v) }), timed: true };
  if (k === "beam") return { move: (g) => beamMove(g, { width: Number(v) }), timed: false };
  if (k === "beamm") return { move: (g) => (g.phase === 1 ? chooseMulligan(g) : beamMove(g, { width: Number(v) })), timed: false };
  throw new Error(spec);
}
const A = bot(aSpec), B = bot(bSpec);

const done = new Set<string>();
if (existsSync(out)) for (const l of readFileSync(out, "utf8").split("\n")) if (l) { const r = JSON.parse(l); done.add(`${r.pair}/${r.game}`); }

function play(teams: [Team, Team], seed: number, aSide: Side) {
  const g = newGame(teams, seed, 0);
  let k = 0, maxTurnMs = 0, turnMs = 0, lastTurn = -1, aMoves = 0, aMs = 0;
  while (g.winner === -1 && k < 4000) {
    const isA = g.active === aSide;
    const t = performance.now();
    const a = (isA ? A : B).move(g);
    const dt = performance.now() - t;
    if (isA) {
      aMoves++; aMs += dt;
      if (g.turn !== lastTurn) { turnMs = 0; lastTurn = g.turn; }
      turnMs += dt; if (turnMs > maxTurnMs) maxTurnMs = turnMs;
    }
    step(g, a); k++;
  }
  return { winner: g.winner, turns: g.turn, aMoves, aMsPerMove: aMs / Math.max(1, aMoves), maxTurnMs };
}

let w = 0, n = 0;
for (let p = start; p < start + nPairs; p++) {
  const ta = randomTeam(50000 + p * 2), tb = randomTeam(50001 + p * 2);
  const games: [Team, Team, Side][] = mode === "mirror"
    ? [[ta, ta, 0], [ta, ta, 1]]
    : [[ta, tb, 0], [ta, tb, 1], [tb, ta, 0], [tb, ta, 1]];
  games.forEach(([x, y, aSide], gi) => {
    if (done.has(`${p}/${gi}`)) return;
    const r = play([x, y], 880000 + p, aSide);
    const win = r.winner === aSide ? 1 : r.winner === 2 || r.winner === -1 ? 0.5 : 0;
    appendFileSync(out, JSON.stringify({ pair: p, game: gi, a: aSpec, b: bSpec, aSide, win, ...r }) + "\n");
    w += win; n++;
    console.log(`pair ${p} game ${gi}: A ${win === 1 ? "勝ち" : win === 0 ? "負け" : "引き分け"} turns=${r.turns} A ${r.aMsPerMove.toFixed(0)}ms/手 最大 ${(r.maxTurnMs / 1000).toFixed(1)}s/ターン  累計 ${w}/${n}`);
  });
}
