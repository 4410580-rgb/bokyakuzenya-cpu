// SPRT の結果(jsonl。台ごとの出力をつないだ物でよい)をまとめて判定する
// ・二項(今までの:2-0 と 0-2 だけ。1-1 は除外)と、1-1 を捨てない三項(ペアの得点 0・0.5・1 の GSPRT。正規近似。Carbon B0)
// ・三項:H0 ペアの平均得点 0.5、H1 = 0.5 + δ(既定 ΔElo +35 ≒ 0.55)。α=β=0.05 → ±2.94
// npx tsx scripts/sprt-judge.ts <jsonl> [--elo1 35]
import { readFileSync } from "node:fs";
const f = process.argv[2];
const i = process.argv.indexOf("--elo1");
const elo1 = i > 0 ? Number(process.argv[i + 1]) : 35;
const p1 = 1 / (1 + Math.pow(10, -elo1 / 400));
const by = new Map<string, Map<number, number[]>>();
for (const l of readFileSync(f, "utf8").split("\n")) if (l) {
  const r = JSON.parse(l);
  const k = `${r.a} vs ${r.b}`;
  const m = by.get(k) ?? new Map(); by.set(k, m);
  const v = m.get(r.pair) ?? []; v[r.game] = r.win; m.set(r.pair, v);
}
for (const [k, m] of by) {
  const xs: number[] = [];
  let W = 0, L = 0, D = 0;
  for (const v of m.values()) {
    if (v[0] === undefined || v[1] === undefined) continue;
    const s = (v[0] + v[1]) / 2;
    xs.push(s);
    if (s >= 1) W++; else if (s <= 0) L++; else D++;
  }
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const varr = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1);
  const llr3 = varr > 0 ? (n * ((mean - 0.5) ** 2 - (mean - p1) ** 2)) / (2 * varr) : 0;
  const llr2 = 0.1823 * W - 0.2231 * L;
  const se = Math.sqrt(varr / Math.max(1, n));
  const elo = (s: number) => (s <= 0 || s >= 1 ? NaN : -400 * Math.log10(1 / s - 1));
  const v3 = llr3 >= 2.94 ? "採用" : llr3 <= -2.94 ? "棄却" : "未決着";
  console.log(`${k}\n  ペア ${n}:2-0 ${W}・0-2 ${L}・1-1 ${D}/A の得点率 ${(mean * 100).toFixed(1)}% ±${(1.96 * se * 100).toFixed(1)}(Elo ${elo(mean).toFixed(0)}、95% ${elo(mean - 1.96 * se).toFixed(0)}〜${elo(mean + 1.96 * se).toFixed(0)})\n  三項 LLR ${llr3.toFixed(2)}(H1 +${elo1} Elo)→ ${v3}/二項 LLR ${llr2.toFixed(2)}`);
}
