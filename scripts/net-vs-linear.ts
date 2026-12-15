// 検証用の試合(net-train.py の is_val と同じ分け方)で、今の線形 Value とネットワークの Value を、ターン終了直後の局面で編成の種類ごとに比べる
// npx tsx scripts/net-vs-linear.ts <重み.bin> <v5 のログ> <v6 のログ>(学習データと同じ順)
import { readFileSync } from "node:fs";
import { newGame, step, aKind, AK, type Side } from "../src/engine/index.ts";
import { learnedWinProb } from "../src/ai/value.ts";
import { encode, newEnc, evalNet, loadNet } from "../src/ai/net.ts";
const [w, ...files] = process.argv.slice(2);
const b = readFileSync(w), net = loadNet(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))), e = newEnc(), M = new Map<string, number[]>();
let gid = 0;
files.forEach((f, fi) => { for (const l of readFileSync(f, "utf8").split("\n")) {
  if (!l) continue; const r = JSON.parse(l); if ((r.winner !== 0 && r.winner !== 1) || !r.pis) continue;
  gid++; if ((((gid * 2654435761) % 4294967296) >>> 7) % 20) continue;
  const d = r.id % 10, k = fi === 0 ? (d < 4 ? "ランダム同士" : d < 7 ? "ティア同士" : "毒デッキ絡み") : d < 4 ? "環境デッキ同士" : d < 6 ? "環境対ティア" : d < 8 ? "ティア同士" : d === 8 ? "毒対環境" : "ランダム同士";
  const g = newGame(r.teams, r.seed, r.firstSide), c = M.get(k) ?? [0, 0, 0, 0, 0, 0]; M.set(k, c); c[5]++;
  try { for (const a of r.actions) { const end = g.phase === 0 && !g.pending && aKind(a) === AK.EndTurn; step(g, a); if (!end || g.winner !== -1) continue;
    const s = g.active as Side, y = r.winner === s, p = learnedWinProb(g, s); encode(g, e); const q = (1 + evalNet(net, e).v) / 2;
    c[0]++; c[1] -= Math.log(y ? p : 1 - p); c[2] -= Math.log(Math.max(1e-6, y ? q : 1 - q)); c[3] += p > 0.5 === y ? 1 : 0; c[4] += q > 0.5 === y ? 1 : 0; } } catch { /* engine の直しで再生できない試合 */ }
} });
for (const [k, c] of M) console.log(`${k}:${c[5]}試合 ${c[0]}局面 logloss 線形 ${(c[1] / c[0]).toFixed(3)} → ネットワーク ${(c[2] / c[0]).toFixed(3)}/正解率 ${(100 * c[3] / c[0]).toFixed(1)}% → ${(100 * c[4] / c[0]).toFixed(1)}%`);
