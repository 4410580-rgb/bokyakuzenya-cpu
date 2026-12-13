// 未確定・確定待ちの計算式はここだけに置く(ミューズの確認で書き換える)。
// 倍率は整数の%(100=等倍)で持つ。浮動小数の 10*1.1=11.000000000000002 で切り上げが狂うのを防ぐ

/** base × pct / 100 を切り上げる(実機の観察:10→11、7→8、12→14 @110%) */
export function ceilPct(base: number, pct: number): number {
  const num = base * pct;
  return Math.floor((num + 99) / 100);
}

/** 被ダメージ時の狂気増加:ceil(最終ダメージ ÷ 最大ライフ ÷ 2 × 100)、上限100 */
export function madnessFromDamage(finalDamage: number, maxHp: number): number {
  if (finalDamage <= 0) return 0;
  const v = Math.floor((finalDamage * 50 + maxHp - 1) / maxHp);
  return v > 100 ? 100 : v;
}
