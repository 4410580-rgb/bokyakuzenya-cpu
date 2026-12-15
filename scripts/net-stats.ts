// 探索の様子の診断(Carbon E0 2往復目):葉の深さ・手が1つしか無い局面で評価した割合・自分の終了を越えた割合。npx tsx scripts/net-stats.ts <重み.bin> [試合数]
import { readFileSync } from "node:fs";
import { newGame, step, legalActions } from "../src/engine/index.ts";
import { searchNet, createNetBot, type NetStats } from "../src/ai/netpuct.ts";
import { loadNet } from "../src/ai/net.ts";
import { randomTeam, varyTeam, META_DECKS, POISON_DECK } from "../src/verify/teams.ts";
const b = readFileSync(process.argv[2]), net = loadNet(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))), N = Number(process.argv[3] ?? 10), META = [POISON_DECK, ...Object.values(META_DECKS)];
for (const pool of ["環境デッキ", "ランダム"]) {
  const A: NetStats = { iters: 0, depth: 0, forced: 0, crossed: 0, legal: 0 }, B: NetStats = { ...A };
  let root = 0, roots = 0, never = 0;
  for (let p = 0; p < N; p++) {
    const t = pool === "ランダム" ? randomTeam(60000 + p) : varyTeam(META[p % 10], 91000 + p), g = newGame([t, t], 770000 + p, 0), bot = createNetBot({ net, maxIters: 150 });
    for (let k = 0; g.winner === -1 && k < 2000; k++) {
      if (g.phase === 0 && k % 6 === 0) { const l = legalActions(g).length; if (l > 1) { root += l; roots++; const c0 = A.crossed; searchNet(g, { net, maxIters: 1300, stats: A }); if (A.crossed === c0) never++; searchNet(g, { net, maxIters: 1300, skipForced: true, stats: B }); } }
      step(g, bot(g));
    }
  }
  const f = (s: NetStats) => `葉の深さ ${(s.depth / s.iters).toFixed(2)}・手が1つだけの局面で評価 ${(100 * s.forced / s.iters).toFixed(1)}%・自分の終了を越えた ${(100 * s.crossed / s.iters).toFixed(1)}%`;
  console.log(`${pool}(${roots}局面・ルートの合法手 ${(root / roots).toFixed(1)}・一度も終了を越えない局面 ${(100 * never / roots).toFixed(1)}%)\n  今のまま:${f(A)}\n  1手だけの局面を飛ばす:${f(B)}`);
}
