// Value の学習(Neon C0 [Q3] step2):ターン終了直後の局面 → 勝ったか。L2 正則化のロジスティック回帰(Adam)。
// 試合単位で 8:2 に分ける(同じ試合の局面は強く相関するため)。出力は src/ai/weights.ts
// 自己対戦のログ(selfplay-log.ts の v2:actions を engine で再生して、ターン終了直後の局面を両方の視点で取り出す)
// 最後のスキルの重みは、出現 --min 回(既定 30)未満の ID を使わず、L2 を密な特徴量の --sparse 倍(既定 8)にする(Neon C0 2往復目)
// npx tsx scripts/train-value.ts [data/selfplay-v2*.jsonl …] [--l2 1e-3] [--epochs 30] [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { CARDS, newGame, step, aKind, AK, type Side } from "../src/engine/index.ts";
import { DENSE_DIMS, denseFeatures } from "../src/ai/features.ts";
import { VALUE_WEIGHTS } from "../src/ai/weights.ts";

const files: string[] = [];
for (let i = 2; i < process.argv.length && !process.argv[i].startsWith("--"); i++) files.push(process.argv[i]);
if (!files.length) files.push("data/selfplay-v2.jsonl");
const file = files.join(",");
const arg = (k: string, d: number) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const l2 = arg("--l2", 1e-3), epochs = arg("--epochs", 30), lr = arg("--lr", 0.01), minCount = arg("--min", 30), sparseMul = arg("--sparse", 8);
const NC = CARDS.length;
const DIM = DENSE_DIMS + 2 * NC; // 密 + 自分の最後のスキル + 相手の最後のスキル

type Row = { x: Float32Array; ls: number; lso: number; y: number; game: number };
const rows: Row[] = [];
let broken = 0;
for (const f of files) for (const l of readFileSync(f, "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l);
  if (r.winner !== 0 && r.winner !== 1) continue;
  if (!r.actions) continue; // v1(特徴量だけの古い形)は使わない
  const g = newGame(r.teams, r.seed, r.firstSide);
  // engine を直した後は、古いログの手が再生できない事がある(その試合は途中までで捨てる。2026-12-14 23:4x C)
  const got: Row[] = [];
  try {
    for (const a of r.actions as number[]) {
      const ended = g.phase === 0 && !g.pending && aKind(a) === AK.EndTurn;
      step(g, a);
      if (ended && g.winner === -1) for (const side of [0, 1] as Side[]) {
        got.push({ x: denseFeatures(g, side), ls: g.players[side].lastSkillDefId, lso: g.players[side ^ 1].lastSkillDefId, y: side === r.winner ? 1 : 0, game: r.id + (f.includes("-b") ? 1e6 : 0) });
      }
    }
  } catch { broken++; continue; }
  rows.push(...got);
}
if (broken) console.log(`再生できなかった試合 ${broken}(engine の直しで手がずれた。捨てた)`);
// 出現の少ない最後のスキルは使わない
const cnt = new Map<number, number>();
for (const r of rows) { cnt.set(r.ls, (cnt.get(r.ls) ?? 0) + 1); cnt.set(-r.lso - 1, (cnt.get(-r.lso - 1) ?? 0) + 1); }
for (const r of rows) { if ((cnt.get(r.ls) ?? 0) < minCount) r.ls = 0; if ((cnt.get(-r.lso - 1) ?? 0) < minCount) r.lso = 0; }
const isVal = (game: number) => ((game * 2654435761) >>> 0) % 10 < 2;
const train = rows.filter((r) => !isVal(r.game)), val = rows.filter((r) => isVal(r.game));
console.log(`局面 ${rows.length}(学習 ${train.length}・検証 ${val.length})、次元 ${DIM}`);

const w = new Float64Array(DIM), m = new Float64Array(DIM), v = new Float64Array(DIM);
const logit = (r: Row) => {
  let z = 0;
  for (let i = 0; i < DENSE_DIMS; i++) z += w[i] * r.x[i];
  if (r.ls > 0) z += w[DENSE_DIMS + r.ls];
  if (r.lso > 0) z += w[DENSE_DIMS + NC + r.lso];
  return z;
};
const loss = (set: Row[]) => {
  let L = 0, acc = 0;
  for (const r of set) {
    const p = 1 / (1 + Math.exp(-logit(r)));
    L -= r.y ? Math.log(Math.max(p, 1e-9)) : Math.log(Math.max(1 - p, 1e-9));
    if ((p > 0.5 ? 1 : 0) === r.y) acc++;
  }
  return { L: L / set.length, acc: acc / set.length };
};
const brier = (set: Row[]) => {
  let b = 0;
  for (const r of set) { const p = 1 / (1 + Math.exp(-logit(r))); b += (p - r.y) ** 2; }
  return b / set.length;
};
// 今の重み(src/ai/weights.ts)の検証の成績:比べる基準
{
  VALUE_WEIGHTS.dense.forEach((x: number, i: number) => { if (i < DENSE_DIMS) w[i] = x; });
  const keyId = new Map(CARDS.map((c, i) => [c?.key, i]));
  for (const [k, x] of Object.entries(VALUE_WEIGHTS.lastSkill as Record<string, number>)) { const i = keyId.get(k); if (i) w[DENSE_DIMS + i] = x; }
  for (const [k, x] of Object.entries(VALUE_WEIGHTS.lastSkillOpp as Record<string, number>)) { const i = keyId.get(k); if (i) w[DENSE_DIMS + NC + i] = x; }
  const b = loss(val);
  console.log(`今の重み:検証 logloss ${b.L.toFixed(4)} Brier ${brier(val).toFixed(4)} 正解率 ${(100 * b.acc).toFixed(1)}%`);
  w.fill(0);
}
let t = 0;
const B = 256, b1 = 0.9, b2 = 0.999;
const g = new Float64Array(DIM);
for (let ep = 0; ep < epochs; ep++) {
  // シャッフル
  for (let i = train.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const tmp = train[i]; train[i] = train[j]; train[j] = tmp; }
  for (let s = 0; s < train.length; s += B) {
    g.fill(0);
    const end = Math.min(train.length, s + B);
    for (let k = s; k < end; k++) {
      const r = train[k];
      const d = 1 / (1 + Math.exp(-logit(r))) - r.y;
      for (let i = 0; i < DENSE_DIMS; i++) g[i] += d * r.x[i];
      if (r.ls > 0) g[DENSE_DIMS + r.ls] += d;
      if (r.lso > 0) g[DENSE_DIMS + NC + r.lso] += d;
    }
    t++;
    const n = end - s;
    for (let i = 0; i < DIM; i++) {
      const gi = g[i] / n + (i < DENSE_DIMS ? l2 : l2 * sparseMul) * w[i];
      if (gi === 0 && w[i] === 0) continue;
      m[i] = b1 * m[i] + (1 - b1) * gi; v[i] = b2 * v[i] + (1 - b2) * gi * gi;
      w[i] -= (lr * (m[i] / (1 - b1 ** t))) / (Math.sqrt(v[i] / (1 - b2 ** t)) + 1e-8);
    }
  }
  if (ep % 5 === 4 || ep === epochs - 1) {
    const a = loss(train), b = loss(val);
    console.log(`epoch ${ep + 1}: 学習 logloss ${a.L.toFixed(4)} 正解率 ${(100 * a.acc).toFixed(1)}% / 検証 logloss ${b.L.toFixed(4)} Brier ${brier(val).toFixed(4)} 正解率 ${(100 * b.acc).toFixed(1)}%`);
  }
}
// 最後のスキルの重みの大きいもの(人が読む用)
const top = [...Array(NC).keys()].filter((i) => w[DENSE_DIMS + i] !== 0).sort((a, b) => w[DENSE_DIMS + b] - w[DENSE_DIMS + a]).slice(0, 10);
console.log("最後のスキルの重み 上位:", top.map((i) => `${CARDS[i].key} ${w[DENSE_DIMS + i].toFixed(2)}`).join(" / "));
if (process.argv.includes("--write")) {
  const keys: Record<string, number> = {};
  for (let i = 1; i < NC; i++) if (Math.abs(w[DENSE_DIMS + i]) > 1e-3) keys[CARDS[i].key] = Math.round(w[DENSE_DIMS + i] * 1e4) / 1e4;
  const keysO: Record<string, number> = {};
  for (let i = 1; i < NC; i++) if (Math.abs(w[DENSE_DIMS + NC + i]) > 1e-3) keysO[CARDS[i].key] = Math.round(w[DENSE_DIMS + NC + i] * 1e4) / 1e4;
  const dense = Array.from(w.slice(0, DENSE_DIMS), (x) => Math.round(x * 1e4) / 1e4);
  writeFileSync("src/ai/weights.ts", `// 学習済みの Value(scripts/train-value.ts が書く。手で直さない)\n// データ ${file}・局面 ${rows.length}・検証 logloss ${loss(val).L.toFixed(4)}\nexport const VALUE_WEIGHTS = ${JSON.stringify({ dense, lastSkill: keys, lastSkillOpp: keysO })};\n`);
  console.log("src/ai/weights.ts を書いた");
}
