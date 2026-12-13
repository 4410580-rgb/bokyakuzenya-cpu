// 学習の1周目のデータ(Neon C0 [Q3] step1):PUCT 同士の自己対戦で、ターン終了直後の局面を両方の視点で記録する
// npx tsx scripts/selfplay-log.ts <試合数> <開始の番号> <ms> [--out data/selfplay-v1.jsonl]
// 1試合1行:{ id, teams, winner, turns, rows: [{ t, side, x:[…], ls, lso }] }(続きから再開できる:同じ id は飛ばす)
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { newGame, step, aKind, AK, type Team, type Side } from "../src/engine/index.ts";
import { createPuctBot } from "../src/ai/puct.ts";
import { randomTeam, POISON_DECK } from "../src/verify/teams.ts";
import { denseFeatures, sparseFeatures } from "../src/ai/features.ts";

const n = Number(process.argv[2] ?? 10), start = Number(process.argv[3] ?? 0), ms = Number(process.argv[4] ?? 100);
const oi = process.argv.indexOf("--out");
const out = oi > 0 ? process.argv[oi + 1] : "data/selfplay-v1.jsonl";
const done = new Set<number>();
if (existsSync(out)) for (const l of readFileSync(out, "utf8").split("\n")) if (l) done.add(JSON.parse(l).id);

for (let id = start; id < start + n; id++) {
  if (done.has(id)) continue;
  // 10試合に1回は毒デッキを入れる(開発者の強いデッキの局面も学ぶ)
  const ta: Team = id % 10 === 3 ? POISON_DECK : randomTeam(300000 + id * 2);
  const tb: Team = randomTeam(300001 + id * 2);
  const g = newGame([ta, tb], 990000 + id);
  const bots = [createPuctBot({ timeMs: ms, seed: id * 2 + 1 }), createPuctBot({ timeMs: ms, seed: id * 2 + 2 })];
  const rows: { t: number; side: number; x: number[]; ls: number; lso: number }[] = [];
  let k = 0;
  const t0 = performance.now();
  while (g.winner === -1 && k < 4000) {
    const a = bots[g.active](g);
    const ended = g.phase === 0 && !g.pending && aKind(a) === AK.EndTurn;
    step(g, a); k++;
    if (ended && g.winner === -1) {
      for (const side of [0, 1] as Side[]) {
        const sp = sparseFeatures(g, side);
        rows.push({ t: g.turn, side, x: Array.from(denseFeatures(g, side), (v) => Math.round(v * 1000) / 1000), ls: sp.lastSkill, lso: sp.lastSkillOpp });
      }
    }
  }
  appendFileSync(out, JSON.stringify({ id, teams: [ta, tb], winner: g.winner, turns: g.turn, rows }) + "\n");
  console.log(`id ${id}: winner=${g.winner} turns=${g.turn} rows=${rows.length} ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
