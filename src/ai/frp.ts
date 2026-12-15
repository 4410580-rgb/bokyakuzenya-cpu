// Fast Rollout Policy(Carbon E1 2026-12-15):ロールアウトの中で両方の側が手を選ぶ、学習した軽い方策。手書きの actionPrior の代わり
// 点数 = 札ごとの表(札・対象の区分・対象のキャラ・選択肢)+ 数値の特徴の線形和。行列積は無い
// 形を変えたら scripts/frp-export.ts と scripts/frp-train.py も揃える
import { CARDS, U, S, gu, gs, alive, effCost, aKind, aIndex, aTarget, aChoice, AK, type GameState, type Action, type Side } from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";

export const FN = 20; // 数値の特徴の数
export const NC = 400, NCH = 64;
/** 種類:0 攻撃・1 スキル・2 キーオーダー・3 運命の札・4 狂気解放・5 終了・6 選ぶ */
export const SHAPE: [string, number][] = [["b", NC], ["r", NC * 4], ["e", NC * NCH], ["c", NC * 4], ["xb", NCH], ["xr", NCH * 4], ["xc", NCH * 4], ["p", NC], ["w", 7 * FN]];
export const NFRP = SHAPE.reduce((a, [, n]) => a + n, 0);
export type Frp = Record<string, Float32Array>;
export function loadFrp(f: Float32Array): Frp { if (f.length !== NFRP) throw new Error("FRP の重みの数が合わない"); const w: Frp = {}; let o = 0; for (const [k, n] of SHAPE) { w[k] = f.subarray(o, o + n); o += n; } return w; }

const KIND = { attack: 0, skill: 1, keyOrder: 2, fate: 3 } as const;
/** 盤面ごとに1回だけ数える物:[手札/10, 狂気100の味方/4, 行動力/10, 自分のターン数/10, 消費0で打てる札/5] */
const G = new Float32Array(5);
export function frpBoard(g: GameState): void {
  const s = g.active as Side, p = g.players[s]; let full = 0, zero = 0;
  for (let u = s * 4; u < s * 4 + 4; u++) if (alive(g, u) && gu(g, u, U.Madness) >= 100) full++;
  for (const c of p.hand) if (effCost(g, s, c) === 0) zero++;
  G[0] = p.hand.length / 10; G[1] = full / 4; G[2] = p.ap / 10; G[3] = p.turnsTaken / 10; G[4] = zero / 5;
}
/** 手の id 4つ(種類・札かキャラ・対象の区分 0なし/1本人/2味方/3敵・選択肢)と対象のキャラを id に、数値の特徴を x に書く */
export function frpFeat(g: GameState, a: Action, id: Int32Array, x: Float32Array): void {
  const s = g.active as Side, k = aKind(a), t = aTarget(a);
  x.fill(0); id[4] = 0;
  let owner = -1, cost = 0;
  if (k === AK.EndTurn) { id[0] = 5; id[1] = id[2] = id[3] = 0; }
  else if (k === AK.Pending) { id[0] = 6; id[1] = g.pending!.options[aIndex(a)]; id[2] = id[3] = 0; return; }
  else {
    if (k === AK.Burst) { owner = aIndex(a); id[0] = 4; id[1] = g.charIds[owner]; }
    else { const c = g.players[s].hand[aIndex(a)], d = CARDS[c.defId]; owner = c.owner; cost = effCost(g, s, c); id[0] = d.asAttack ? 0 : KIND[d.kind]; id[1] = c.defId; }
    id[2] = t < 0 ? 0 : t === owner ? 1 : t >> 2 === s ? 2 : 3; id[3] = aChoice(a);
    if (t >= 0) {
      id[4] = g.charIds[t];
      const hp = gu(g, t, U.Hp) + gu(g, t, U.Shield), m = gu(g, t, U.Madness);
      x[8] = gu(g, t, U.FateDefId) ? 1 : 0; x[9] = hp / 100; x[10] = gu(g, t, U.Hp) / Math.max(1, gu(g, t, U.MaxHp)); x[11] = hp <= 12 ? 1 : 0; x[12] = hp <= 25 ? 1 : 0; x[13] = gs(g, t, S.Barrier) > 0 ? 1 : 0;
      x[14] = m / 100; x[15] = m >= 100 ? 1 : 0; x[16] = gs(g, t, S.FateDisabledThisTurn) > 0 ? 1 : 0; x[17] = Math.min(3, gs(g, t, S.Poison) / 10); x[18] = alive(g, t) ? 0 : 1; x[19] = (t & 3) / 3;
    }
  }
  x[0] = G[0]; x[1] = G[1]; x[2] = G[2]; x[3] = G[3]; x[4] = G[4]; x[5] = cost / 5; x[6] = cost > 0 && cost * 1 === g.players[s].ap ? 1 : 0; x[7] = (g.players[s].ap - cost) / 10;
}
const ID = new Int32Array(5), X = new Float32Array(FN), P = new Float64Array(512);
export function frpLogit(w: Frp, g: GameState, a: Action): number {
  frpFeat(g, a, ID, X);
  const k = ID[0], i = ID[1];
  if (k === 6) return w.p[i];
  let s = 0;
  for (let j = 0, o = k * FN; j < FN; j++) s += w.w[o + j] * X[j];
  if (k < 4) { s += w.b[i] + w.r[i * 4 + ID[2]] + w.c[i * 4 + ID[3]]; if (ID[2]) s += w.e[i * NCH + ID[4]]; }
  else if (k === 4) s += w.xb[i] + w.xr[i * 4 + ID[2]] + w.xc[i * 4 + ID[3]];
  return s;
}
/** softmax で1つ選ぶ */
export function frpPick(w: Frp, g: GameState, acts: Action[], rs: { v: number }): Action {
  const n = acts.length; if (n === 1) return acts[0];
  frpBoard(g);
  let mx = -Infinity, sum = 0;
  for (let i = 0; i < n; i++) { const v = frpLogit(w, g, acts[i]); P[i] = v; if (v > mx) mx = v; }
  for (let i = 0; i < n; i++) sum += P[i] = Math.exp(P[i] - mx);
  rs.v = nextU32(rs.v);
  let r = ((rs.v >>> 0) / 4294967296) * sum;
  for (let i = 0; i < n; i++) { r -= P[i]; if (r <= 0) return acts[i]; }
  return acts[n - 1];
}
