// 学習の1イテレーション目のデータ(Neon C0 [Q3] step1):PUCT 同士の自己対戦で、ターン終了直後の局面を両方の視点で記録する
// npx tsx scripts/selfplay-log.ts <試合数> <開始の番号> <反復数> [--out data/selfplay-v2.jsonl] [--v5]
//   --v5(Carbon B0 Phase C):prior=tree_hold・ルートのノイズ ε=0.25・通算6ターン目まで訪問数に比例して選ぶ・ルートの訪問分布 π を記録・
//   デッキはランダム40%・ティアで選んだ編成30%・毒デッキ絡み30%(相手はランダムかティア)
// 1試合1行:{ id, seed, teams, firstSide, winner, turns, actions:[…] }(続きから再開できる:同じ id は飛ばす)
// 特徴量は書かない:scripts/train-value.ts が actions を engine で再生して取り出す(特徴量を足しても採り直さない。Neon C0 2往復目 [Q3])
// 探索は固定反復数(既定 400)。通算2ターン目までは訪問数に比例して手を選ぶ
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { newGame, step, type Team, type Side } from "../src/engine/index.ts";
import { createPuctBot } from "../src/ai/puct.ts";
import { randomTeam, tierTeam, varyTeam, POISON_DECK, META_DECKS } from "../src/verify/teams.ts";

const n = Number(process.argv[2] ?? 10), start = Number(process.argv[3] ?? 0), iters = Number(process.argv[4] ?? 400);
const oi = process.argv.indexOf("--out");
const out = oi > 0 ? process.argv[oi + 1] : "data/selfplay-v2.jsonl";
// --v6(2026-12-14 23:3x C):v5 の設定+環境デッキを混ぜる(環境デッキ同士40%・環境デッキ対ティア20%・ティア同士20%・毒デッキ対環境デッキ10%・ランダム10%。環境デッキは半分を少し崩す)
const v6 = process.argv.includes("--v6");
const v5 = v6 || process.argv.includes("--v5");
const META = Object.values(META_DECKS);
const done = new Set<number>();
if (existsSync(out)) for (const l of readFileSync(out, "utf8").split("\n")) if (l) done.add(JSON.parse(l).id);

for (let id = start; id < start + n; id++) {
  if (done.has(id)) continue;
  // 10試合に1回は毒デッキを入れる(開発者の強いデッキの局面も学ぶ)
  let ta: Team, tb: Team;
  if (!v5) { ta = id % 10 === 3 ? POISON_DECK : randomTeam(300000 + id * 2); tb = randomTeam(300001 + id * 2); }
  else if (v6) {
    const m = id % 10;
    const meta = (k: number) => varyTeam(META[((id * 7 + k * 3) >>> 0) % META.length], 700000 + id * 2 + k);
    if (m < 4) { ta = meta(0); tb = meta(1); }
    else if (m < 6) { ta = meta(0); tb = tierTeam(700001 + id * 2); }
    else if (m < 8) { ta = tierTeam(700000 + id * 2); tb = tierTeam(700001 + id * 2); }
    else if (m === 8) { ta = POISON_DECK; tb = meta(1); }
    else { ta = randomTeam(700000 + id * 2); tb = randomTeam(700001 + id * 2); }
    if (id & 2) [ta, tb] = [tb, ta];
  } else {
    const m = id % 10;
    if (m < 4) { ta = randomTeam(500000 + id * 2); tb = randomTeam(500001 + id * 2); }
    else if (m < 7) { ta = tierTeam(500000 + id * 2); tb = tierTeam(500001 + id * 2); }
    else { ta = POISON_DECK; tb = m === 9 ? randomTeam(500001 + id * 2) : tierTeam(500001 + id * 2); }
    if (id & 2) [ta, tb] = [tb, ta]; // 毒デッキが片側に偏らないように
  }
  const seed = 990000 + id, firstSide = (id & 1) as Side;
  const g = newGame([ta, tb], seed, firstSide);
  const actions: number[] = [];
  const pis: [number, [number, number][]][] = []; // [何手目, [手, 訪問数]…](v5)
  const onRoot = v5 ? (_g: unknown, pi: [number, number][]) => { pis.push([actions.length, pi.filter((x) => x[1] > 0)]); } : undefined;
  const bopt = v5 ? { prior: "tree_hold" as const, rootNoise: 0.25, sampleTurns: 6, onRoot } : { sampleTurns: 2 };
  const bots = [createPuctBot({ maxIters: iters, seed: id * 2 + 1, ...bopt }), createPuctBot({ maxIters: iters, seed: id * 2 + 2, ...bopt })];
  let k = 0;
  const t0 = performance.now();
  while (g.winner === -1 && k < 4000) {
    const a = bots[g.active](g);
    actions.push(a);
    step(g, a); k++;
  }
  appendFileSync(out, JSON.stringify({ id, seed, teams: [ta, tb], firstSide, winner: g.winner, turns: g.turn, actions, ...(v5 ? { pis } : {}) }) + "\n");
  console.log(`id ${id}: winner=${g.winner} turns=${g.turn} moves=${actions.length} ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
