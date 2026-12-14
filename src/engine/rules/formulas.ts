// 未確定・確定待ちの計算式はここだけに置く(ミューズの答えで書き換える)。
// 倍率は%の整数で持つ。浮動小数の 10*1.1=11.000000000000002 で切り上げが狂わないよう、切り上げは小さい誤差を許す

const EPS = 1e-7;
export function ceilSafe(x: number): number {
  return Math.ceil(x - EPS);
}

/** base × pct / 100 を切り上げる(実機の観察:10→11、7→8、12→14 @110%) */
export function ceilPct(base: number, pct: number): number {
  return ceilSafe((base * pct) / 100);
}

/** 被ダメージ時の狂気増加:ceil(最終ダメージ ÷ 最大ライフ ÷ 2 × 100)、上限100 */
export function madnessFromDamage(finalDamage: number, maxHp: number): number {
  if (finalDamage <= 0 || maxHp <= 0) return 0;
  const v = ceilSafe((finalDamage * 50) / maxHp);
  return v > 100 ? 100 : v;
}

/**
 * 狂気増加の元にするダメージ。ユーザー確認の式は「ceil(基礎ダメージ × 軟化1.25 / 堅固0.5)」(Neon E0 [Q1] B1)。
 * 基礎が状態異常の2倍の後か前か・攻撃側の補正を含むかはミューズ確認
 */
export function madnessBasis(base: number, _final: number, vulnerable: boolean, sturdy: boolean): number {
  let x = base;
  if (vulnerable) x = (x * 125) / 100;
  if (sturdy) x = x / 2;
  return ceilSafe(x);
}

export interface DamageFactors {
  base: number;
  flat: number; // 力・カード固有の固定加算
  upPct: number; // 加算でまとめる上昇%(特効×10・成長・運命の札・カードの%)。観察:落日5%+成長5%=+10%(加算)
  downEffPts: number; // 特効減少の点数(乗算で効く)
  empower: boolean;
  weaken: boolean;
  chargePts: number; // 蓄力(「攻撃」のみ)
  vulnerable: boolean;
  sturdy: boolean;
  weakPoint: boolean;
  confusionPct: number; // 認知錯乱の減少%(15〜35)
  extraMulPct: number; // カード固有の乗算(ロータンの貫通50%・私的な休息の2倍など)。既定100
}

/**
 * ダメージ計算(仮決め:Neon E0 の順)。
 * 基礎+固定 → ×(100+上昇%) → ×特効減少 → ×強化/倦怠 → ×蓄力 → ×認知錯乱 → ×軟化/堅固/弱点 → ×固有 → 切り上げ
 * 加算と乗算の区切り・端数を何回切るかはミューズ確認
 */
export function calcDamage(f: DamageFactors): number {
  let x = f.base + f.flat;
  if (x <= 0) return 0;
  x = (x * (100 + f.upPct)) / 100;
  if (f.downEffPts > 0) x = (x * Math.max(0, 100 - 10 * f.downEffPts)) / 100;
  if (f.empower) x = (x * 125) / 100;
  if (f.weaken) x = (x * 50) / 100;
  if (f.chargePts > 0) x = (x * (100 + 50 * f.chargePts)) / 100;
  if (f.confusionPct > 0) x = (x * (100 - f.confusionPct)) / 100;
  if (f.vulnerable) x = (x * 125) / 100;
  if (f.sturdy) x = (x * 50) / 100;
  if (f.weakPoint) x = (x * 150) / 100;
  if (f.extraMulPct !== 100) x = (x * f.extraMulPct) / 100;
  return ceilSafe(x);
}

/** 治癒・シールドの量(特効・成長・運命の札の%、特効減少、重傷、死闘) */
export function calcHealOrShield(base: number, upPct: number, downEffPts: number, grief: boolean, deathMatch: number, confusionPct = 0): number {
  if (base <= 0) return 0;
  let x = (base * (100 + upPct)) / 100;
  if (confusionPct > 0) x = (x * (100 - confusionPct)) / 100;
  if (downEffPts > 0) x = (x * Math.max(0, 100 - 10 * downEffPts)) / 100;
  if (grief) x = x / 2;
  for (let i = 0; i < deathMatch; i++) x = x / 2;
  const v = ceilSafe(x);
  return v < 1 ? 1 : v; // 死闘で減っても最低1(ユーザー確認)
}

/** 出血の点数に効く軟化(+25%)・弱点(+50%) */
export function bleedPoints(n: number, vulnerable: boolean, weakPoint: boolean): number {
  let x = n;
  if (vulnerable) x = (x * 125) / 100;
  if (weakPoint) x = (x * 150) / 100;
  return ceilSafe(x);
}

/** バリアの累積上限 */
export function barrierCap(deathMatch: number): number {
  return Math.max(0, 3 - deathMatch);
}

/** 貫通の対象:後ろで生きている最初のキャラ。死んでいるキャラは飛ばす(ユーザー確認) */
export const PIERCE_SKIPS_DEAD = true;

/** 多段で固定の単体対象が途中で倒れたら残りは打ち切り(仮決め) */
export const MULTIHIT_STOP_ON_DEATH = true;

/** バリアで止まるのはダメージだけ。麻痺・纏着・昏睡・毒などの付与は止まらない(ユーザー確認 2026-12-14) */
export const BARRIER_BLOCKS_STATUS = false;

/** 「スキル」の範囲:キャラのスキル3枚+派生カード(「攻撃」として扱うものも含む。仮決め) */
export function isSkillCard(kind: string): boolean {
  return kind === "skill";
}

/** 戦闘開始時の狂気:全員20(動画とユーザー確認 2026-12-14) */
export const START_MADNESS = 20;
/** 自分のターン終了時に、自分の覚醒体全員が獲得する狂気。相手側には入らない(ユーザー確認 2026-12-14) */
export const TURN_END_MADNESS = 10;

/**
 * 不思議な効果(カレン・春の詩集・華麗な光景・無声の宴)の中身。実機のお試し戦闘で見えた物(2026-12-14 08:58〜09:08。全部かは未確認)。
 * [状態, 点数] から等確率で1つ(開発者の観察:確率は同じ)。麻痺・纏着は5ダメージを伴う。遅延狂気・遅延治癒は下の印
 */
export const MYST_DELAY_MADNESS = 1000;
export const MYST_DELAY_HEAL = 1001;
export const MYSTERY_BUFFS: [number, number][] = [
  [MYST_DELAY_MADNESS, 30], [1 /* Charge 蓄力 */, 1], [12 /* Counter 反撃 */, 8], [11 /* Barrier バリア */, 1], [MYST_DELAY_HEAL, 20], [3 /* Sturdy 堅固 */, 1],
];
export const MYSTERY_DEBUFFS: [number, number][] = [
  [22 /* Void 虚無 */, 1], [5 /* Weaken 倦怠 */, 1], [13 /* Paralyze 麻痺(5ダメージ) */, 5], [21 /* Grief 重傷 */, 1], [16 /* Poison 毒 */, 5],
  [15 /* Entangle 纏着(5ダメージ) */, 5], [20 /* Slow 鈍化 */, 1], [17 /* Bleed 出血 */, 10], [2 /* Vulnerable 軟化 */, 1],
];
