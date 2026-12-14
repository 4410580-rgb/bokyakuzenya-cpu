// 学習済みの Value(ロジスティック回帰)。side から見た勝率 p を返す(Neon C0 [Q3] step2)
import { CARDS, cardId, type GameState, type Side } from "../engine/index.ts";
import { denseFeatures, DENSE_DIMS } from "./features.ts";
import { VALUE_WEIGHTS } from "./weights.ts";

const dense = new Float64Array(DENSE_DIMS);
VALUE_WEIGHTS.dense.forEach((v, i) => { if (i < DENSE_DIMS) dense[i] = v; });
const ls = new Float64Array(CARDS.length + 1), lso = new Float64Array(CARDS.length + 1);
for (const [k, v] of Object.entries(VALUE_WEIGHTS.lastSkill)) ls[cardId(k)] = v;
for (const [k, v] of Object.entries(VALUE_WEIGHTS.lastSkillOpp)) lso[cardId(k)] = v;
// 特徴量を末尾に足した時は、学び直すまで足した分の重みを0で使う
export const hasLearnedValue = VALUE_WEIGHTS.dense.length > 0 && VALUE_WEIGHTS.dense.length <= DENSE_DIMS;

export function learnedWinProb(g: GameState, side: Side): number {
  const x = denseFeatures(g, side);
  let z = 0;
  for (let i = 0; i < DENSE_DIMS; i++) z += dense[i] * x[i];
  z += ls[g.players[side].lastSkillDefId] ?? 0;
  z += lso[g.players[side ^ 1].lastSkillDefId] ?? 0;
  return 1 / (1 + Math.exp(-z));
}
