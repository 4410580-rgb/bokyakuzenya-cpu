// 200ms あたりの反復数を固定の局面で比べる(Neon C0 2往復目 [Q1] 手順1)
import { newGame, step, type GameState } from "../src/engine/index.ts";
import { searchPuct } from "../src/ai/puct.ts";
import { searchPuct as searchV1 } from "../src/ai/puct_v1.ts";
import { beamMove } from "../src/ai/beam.ts";
import { randomTeam } from "../src/verify/teams.ts";
const states: GameState[] = [];
for (let i = 0; states.length < 20; i++) {
  const g = newGame([randomTeam(70000 + i * 2), randomTeam(70001 + i * 2)], 4242 + i);
  let k = 0;
  while (g.winner === -1 && k < 4000 && g.turn < 6) { step(g, beamMove(g, { width: 4 })); k++; }
  if (g.winner === -1 && g.phase === 0) states.push(g);
}
for (let w = 0; w < 10; w++) { searchPuct(states[w], { timeMs: 30 }); searchV1(states[w], { timeMs: 30 }); } // 温める
let a = 0, b = 0;
for (const g of states) { a += searchV1(g, { timeMs: 200 }).iters; b += searchPuct(g, { timeMs: 200 }).iters; }
console.log(`200ms あたりの反復数(20局面の平均):v1 ${(a / 20).toFixed(0)} / 今 ${(b / 20).toFixed(0)}(${(100 * b / a - 100).toFixed(0)}%)`);
