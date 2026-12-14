// Value 学習の特徴量(Neon C0 [Q3] step1・[Q4] 1)。side から見た「自分−相手」の密な特徴量と、ターンをまたぐ準備のスパースな特徴量。
// 学習はターン終了直後の局面だけ(残りの行動力が中途半端な局面を混ぜない)
import { gu, gs, alive, unitsOf, livingOf, frontOf, handLimit, enemySide, CARDS, CHAR_LIST, U, S, DelayedKind, effCost, histDef, histTurn, histUsed, type GameState, type Side } from "../engine/index.ts";
import { tauntFeatures } from "./taunt.ts";
import { FATE_TIER, TIER_WEIGHT, UNKNOWN_TIER_WEIGHT } from "./tiers.ts";

/** 状態のうち公開の物(内部フラグは除く) */
export const PUBLIC_ST = S.ApBorrow + 1; // = 34

const SIDE_DIMS = 14 + PUBLIC_ST;
const HOLD_DIMS = 9;
const BURST_DIMS = 10;
export const DENSE_DIMS = SIDE_DIMS + 9 + HOLD_DIMS + BURST_DIMS; // 自分−相手の差 + 手番まわり + 最後のスキルのコスト(自分・相手)+ 挑発の3つ(自分−相手)+ 取っておく価値の事実と交差項(自分−相手)

/**
 * 取っておく価値の事実と交差項(Carbon B0 Phase C。重みは手で決めず学習に任せる。全て EndTurn 直後の確定盤面で取る)
 * [0コストの札, キーオーダー(派生でない), 後の先の有無, 低コストの攻撃(消費1以下), 最大ライフから15以上減っている味方,
 *  後の先×重い札(消費4以上), 低コストの攻撃×減っている味方, 運命の札のティアの合計(付いている物+手札), 環行・ラモンナの次に拾う2枚]
 */
function holdFeat(g: GameState, side: Side, out: Float32Array) {
  const p = g.players[side];
  let zero = 0, ko = 0, sen = 0, lowAtk = 0, heavy = 0, fateTier = 0;
  const tierOf = (id: number) => { const t = FATE_TIER[CARDS[id]?.key]; return t ? TIER_WEIGHT[t] : UNKNOWN_TIER_WEIGHT; };
  for (const c of p.hand) {
    const d = CARDS[c.defId];
    const cost = effCost(g, side, c);
    if (d.kind === "fate") { fateTier += tierOf(c.defId); continue; }
    if (cost === 0) zero++;
    if (d.key === "後の先") sen = 1; // 後攻がもらう札(派生の印が付いている)
    else if (d.kind === "keyOrder" && !d.derived) ko++;
    if ((d.kind === "attack" || d.asAttack) && cost <= 1) lowAtk++;
    if (typeof d.cost === "number" && d.cost >= 4) heavy++;
  }
  let hurt = 0, ram = 0;
  for (const u of unitsOf(side)) {
    if (!alive(g, u)) continue;
    if (gu(g, u, U.MaxHp) - gu(g, u, U.Hp) >= 15) hurt++;
    const f = gu(g, u, U.FateDefId);
    if (f) fateTier += tierOf(f);
    if (CHAR_LIST[g.charIds[u]]?.key === "環行・ラモンナ") {
      // 狂気解放で拾うのはまだ拾っていない直近2件のスキル(今のターンより前):その基礎コストの合計(履歴が汚れていると安い札を拾う)
      const sh = p.skillHistory;
      let pick = 0, got = 0;
      for (let i = sh.length - 1; i >= 0 && got < 2; i--) {
        if (histTurn(sh[i]) >= g.turn || histUsed(sh[i]) & 1) continue;
        const c = CARDS[histDef(sh[i])]?.cost; got++;
        if (typeof c === "number") pick += c;
      }
      ram = Math.max(ram, (Math.min(100, gu(g, u, U.Madness)) / 100) * (pick / 8));
    }
  }
  out[0] = zero / 3; out[1] = ko / 2; out[2] = sen; out[3] = lowAtk / 3; out[4] = hurt / 4;
  out[5] = sen * heavy; out[6] = (lowAtk * hurt) / 4; out[7] = fateTier / 5; out[8] = ram;
}

/**
 * 一斉解放と手札の事実(2026-12-14 23:3x C。開発者の環境デッキの回し方と Neon C0 の案。キャラ名は書かない)。末尾に足したので、古い重みはここが0のまま使える
 * [手札の上限超え(11〜12枚), 手札の上限の増え, 狂気100の味方の数の2乗(そろうほど価値), 次のターンに100へ届く味方,
 *  運命の札の数×狂気の準備, 手札の枚数×狂気100の味方, 相手の死亡時の札×こちらの纏着の札, 山札の残り, 前列以外の味方の一番低いライフの割合, 倒しやすい敵(ライフ+シールド55以下)]
 */
function burstFeat(g: GameState, side: Side, out: Float32Array) {
  const p = g.players[side];
  const opp = enemySide(side);
  let mfull = 0, msum = 0, next = 0, fate = 0;
  const atk = new Map<number, number>();
  for (const c of p.hand) { const d = CARDS[c.defId]; if (d.kind === "attack" || d.asAttack) atk.set(c.owner, (atk.get(c.owner) ?? 0) + 1); }
  for (const u of livingOf(g, side)) {
    const m = gu(g, u, U.Madness);
    if (m >= 100) mfull++;
    else { if (m >= 70) msum++; if (m + 10 + 20 * (atk.get(u) ?? 0) >= 100) next++; }
    if (gu(g, u, U.FateDefId)) fate++;
  }
  let tangle = 0;
  for (const c of p.hand) if (CARDS[c.defId].text?.includes("纏着")) { tangle = 1; break; }
  let deathFate = 0;
  for (const u of livingOf(g, opp)) { const f = gu(g, u, U.FateDefId); if (f && CARDS[f].fate?.onDeath) deathFate++; }
  const front = frontOf(g, side);
  let minBack = 1;
  for (const u of livingOf(g, side)) if (u !== front) minBack = Math.min(minBack, (gu(g, u, U.Hp) + gu(g, u, U.Shield)) / Math.max(1, gu(g, u, U.MaxHp)));
  let killable = 0;
  for (const u of livingOf(g, opp)) if (gu(g, u, U.Hp) + gu(g, u, U.Shield) <= 55) killable++;
  const lim = handLimit(g, side);
  out[0] = Math.max(0, p.hand.length - 10) / 2;
  out[1] = (lim - 10) / 2;
  out[2] = (mfull * mfull) / 16;
  out[3] = next / 4;
  out[4] = (fate / 4) * ((mfull + 0.5 * msum) / 4);
  out[5] = (Math.min(p.hand.length, lim) / 10) * (mfull / 4);
  out[6] = tangle * (deathFate / 2);
  out[7] = p.deck.length / 26;
  out[8] = minBack;
  out[9] = killable / 4;
}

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
  // 取っておく価値(Carbon B0 Phase C)。末尾に足したので、古い重みはここが0のまま使える
  const ha = new Float32Array(HOLD_DIMS), hb = new Float32Array(HOLD_DIMS);
  holdFeat(g, side, ha); holdFeat(g, enemySide(side), hb);
  for (let i = 0; i < HOLD_DIMS; i++) out[SIDE_DIMS + 9 + i] = ha[i] - hb[i];
  const ba = new Float32Array(BURST_DIMS), bb = new Float32Array(BURST_DIMS);
  burstFeat(g, side, ba); burstFeat(g, enemySide(side), bb);
  for (let i = 0; i < BURST_DIMS; i++) out[SIDE_DIMS + 9 + HOLD_DIMS + i] = ba[i] - bb[i];
  return out;
}

/** ターンをまたぐ準備のスパースな特徴量:自分の最後のスキル(defId)・自分の編成の覚醒体(charId)との組はモデル側で作る */
export function sparseFeatures(g: GameState, side: Side): { lastSkill: number; lastSkillOpp: number } {
  return { lastSkill: g.players[side].lastSkillDefId, lastSkillOpp: g.players[enemySide(side)].lastSkillDefId };
}
