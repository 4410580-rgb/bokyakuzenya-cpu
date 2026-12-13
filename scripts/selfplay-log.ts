// 学習の1周目のデータ(Neon C0 [Q3] step1):PUCT 同士の自己対戦で、ターン終了直後の局面を両方の視点で記録する
// npx tsx scripts/selfplay-log.ts <試合数> <開始の番号> <反復数> [--out data/selfplay-v2.jsonl]
// 1試合1行:{ id, seed, teams, firstSide, winner, turns, actions:[…] }(続きから再開できる:同じ id は飛ばす)
// 特徴量は書かない:scripts/train-value.ts が actions を engine で再生して取り出す(特徴量を足しても採り直さない。Neon C0 2往復目 [Q3])
// 探索は固定反復数(既定 400)。通算2ターン目までは訪問数に比例して手を選ぶ
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { newGame, step, type Team, type Side } from "../src/engine/index.ts";
import { createPuctBot } from "../src/ai/puct.ts";
import { randomTeam, POISON_DECK } from "../src/verify/teams.ts";

const n = Number(process.argv[2] ?? 10), start = Number(process.argv[3] ?? 0), iters = Number(process.argv[4] ?? 400);
const oi = process.argv.indexOf("--out");
const out = oi > 0 ? process.argv[oi + 1] : "data/selfplay-v2.jsonl";
const done = new Set<number>();
if (existsSync(out)) for (const l of readFileSync(out, "utf8").split("\n")) if (l) done.add(JSON.parse(l).id);

for (let id = start; id < start + n; id++) {
  if (done.has(id)) continue;
  // 10試合に1回は毒デッキを入れる(開発者の強いデッキの局面も学ぶ)
  const ta: Team = id % 10 === 3 ? POISON_DECK : randomTeam(300000 + id * 2);
  const tb: Team = randomTeam(300001 + id * 2);
  const seed = 990000 + id, firstSide = (id & 1) as Side;
  const g = newGame([ta, tb], seed, firstSide);
  const bots = [createPuctBot({ maxIters: iters, seed: id * 2 + 1, sampleTurns: 2 }), createPuctBot({ maxIters: iters, seed: id * 2 + 2, sampleTurns: 2 })];
  const actions: number[] = [];
  let k = 0;
  const t0 = performance.now();
  while (g.winner === -1 && k < 4000) {
    const a = bots[g.active](g);
    actions.push(a);
    step(g, a); k++;
  }
  appendFileSync(out, JSON.stringify({ id, seed, teams: [ta, tb], firstSide, winner: g.winner, turns: g.turn, actions }) + "\n");
  console.log(`id ${id}: winner=${g.winner} turns=${g.turn} moves=${actions.length} ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
