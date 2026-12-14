// Value 学習の特徴量(Neon C0 [Q3] step1・[Q4] 1)。side から見た「自分−相手」の密な特徴量と、ターンをまたぐ準備のスパースな特徴量。
// 学習はターン終了直後の局面だけ(残りの行動力が中途半端な局面を混ぜない)
import { gu, gs, alive, unitsOf, enemySide, CARDS, U, S, DelayedKind, type GameState, type Side } from "../engine/index.ts";
import { tauntFeatures } from "./taunt.ts";

/** 状態のうち公開の物(内部フラグは除く) */
export const PUBLIC_ST = S.ApBorrow + 1; // = 34

const SIDE_DIMS = 14 + PUBLIC_ST;
export const DENSE_DIMS = SIDE_DIMS + 9; // 自分−相手の差 + 手番まわり + 最後のスキルのコスト(自分・相手)+ 挑発の3つ(自分−相手)

function sideFeat(g: GameState, side: Side, out: Float32Array) {
  // 概算のスケールで割って揃える(L2 正則化が均一に効くように)
  let alv = 0, hp = 0, ratio = 0, sh = 0, mfull = 0, msum = 0, fate = 0, low = 0;
  for (const u of unitsOf(side)) {
    if (!alive(g, u)) continue;
    alv++;
    const h = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp);
    hp += h; ratio += h / mx; sh += gu(g, u, U.Shield);
    const m = gu(g, u, U.Madness);
    if (m >= 100) mfull++; else if (m >= 70) msum++;
    if (gu(g, u, U.FateDefId)) fate++;
    if (h + gu(g, u, U.Shield) <= 20) low++;
    for (let s = 0; s < PUBLIC_ST; s++) out[14 + s] += gs(g, u, s) / 10;
  }
  const p = g.players[side];
  let dh = 0, dm = 0;
  for (const d of g.delayed) {
    if (d.side !== side) continue;
    if (d.kind === DelayedKind.Heal) dh += d.value; else if (d.kind === DelayedKind.Madness) dm += d.value;
  }
  let big = 0, fateHand = 0;
  for (const c of p.hand) {
    const d = CARDS[c.defId];
    if (d.kind === "fate") fateHand++;
    else if (typeof d.cost === "number" && d.cost >= 4) big++;
  }
  out[0] += alv; out[1] += hp / 100; out[2] += ratio; out[3] += sh / 50; out[4] += mfull; out[5] += msum;
  out[6] += fate; out[7] += low; out[8] += p.apMax / 5; out[9] += Math.min(p.hand.length, 10) / 5; out[10] += big;
  out[11] += fateHand; out[12] += dh / 50; out[13] += dm / 50;
}

/** side から見た密な特徴量 */
export function denseFeatures(g: GameState, side: Side): Float32Array {
  const a = new Float32Array(SIDE_DIMS), b = new Float32Array(SIDE_DIMS);
  sideFeat(g, side, a);
  sideFeat(g, enemySide(side), b);
  const out = new Float32Array(DENSE_DIMS);
  for (let i = 0; i < SIDE_DIMS; i++) out[i] = a[i] - b[i];
  out[SIDE_DIMS] = g.turn / 20;
  out[SIDE_DIMS + 1] = g.firstSide === side ? 1 : 0;
  out[SIDE_DIMS + 2] = g.active === side ? 1 : 0; // 次に動くのが自分か
  out[SIDE_DIMS + 3] = 1; // バイアス
  // 最後のスキルの基礎コスト(ターンをまたぐ準備を少ない試合でも拾う。Neon C0 2往復目 [Q3])
  const lc = (id: number) => { const c = id ? CARDS[id]?.cost : 0; return typeof c === "number" ? c / 5 : 0; };
  out[SIDE_DIMS + 4] = lc(g.players[side].lastSkillDefId);
  out[SIDE_DIMS + 5] = lc(g.players[enemySide(side)].lastSkillDefId);
  // 挑発の打ち方(開発者 2026-12-14 17:15):手札の挑発のカード・付いている挑発×単体の狂気解放の脅威・同×単体のスキル(自分−相手)。末尾に足したので、古い重みはここが0のまま使える
  const ta = tauntFeatures(g, side), tb = tauntFeatures(g, enemySide(side));
  out[SIDE_DIMS + 6] = ta[0] - tb[0];
  out[SIDE_DIMS + 7] = ta[1] - tb[1];
  out[SIDE_DIMS + 8] = ta[2] - tb[2];
  return out;
}

/** ターンをまたぐ準備のスパースな特徴量:自分の最後のスキル(defId)・自分の編成の覚醒体(charId)との組はモデル側で作る */
export function sparseFeatures(g: GameState, side: Side): { lastSkill: number; lastSkillOpp: number } {
  return { lastSkill: g.players[side].lastSkillDefId, lastSkillOpp: g.players[enemySide(side)].lastSkillDefId };
}
