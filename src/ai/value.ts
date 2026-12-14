// 学習済みの Value(ロジスティック回帰)。side から見た勝率 p を返す(Neon C0 [Q3] step2)
// 新旧を比べる時のため、1つ前の重み(weights_prev.ts)も持つ(useValueSet で切り替える)
import { CARDS, cardId, type GameState, type Side } from "../engine/index.ts";
import { denseFeatures, DENSE_DIMS } from "./features.ts";
import { VALUE_WEIGHTS } from "./weights.ts";
import { VALUE_WEIGHTS_PREV } from "./weights_prev.ts";

type W = { dense: number[]; lastSkill: Record<string, number>; lastSkillOpp: Record<string, number> };
function load(src: W) {
  const dense = new Float64Array(DENSE_DIMS);
  src.dense.forEach((v, i) => { if (i < DENSE_DIMS) dense[i] = v; });
  const ls = new Float64Array(CARDS.length + 1), lso = new Float64Array(CARDS.length + 1);
  for (const [k, v] of Object.entries(src.lastSkill)) ls[cardId(k)] = v;
  for (const [k, v] of Object.entries(src.lastSkillOpp)) lso[cardId(k)] = v;
  return { dense, ls, lso };
}
const SETS = { cur: load(VALUE_WEIGHTS), prev: load(VALUE_WEIGHTS_PREV) };
let set = SETS.cur;
/** 探索の初めに呼ぶ(searchPuct が budget.valueSet で切り替える) */
export function useValueSet(name: "cur" | "prev" = "cur") { set = SETS[name]; }
// 特徴量を末尾に足した時は、学び直すまで足した分の重みを0で使う
export const hasLearnedValue = VALUE_WEIGHTS.dense.length > 0 && VALUE_WEIGHTS.dense.length <= DENSE_DIMS;

export function learnedWinProb(g: GameState, side: Side): number {
  const x = denseFeatures(g, side);
  const { dense, ls, lso } = set;
  let z = 0;
  for (let i = 0; i < DENSE_DIMS; i++) z += dense[i] * x[i];
  z += ls[g.players[side].lastSkillDefId] ?? 0;
  z += lso[g.players[side ^ 1].lastSkillDefId] ?? 0;
  return 1 / (1 + Math.exp(-z));
}
