// 自己対戦の深く読んだ局面(pis)から、Fast Rollout Policy の学習データを書き出す。npx tsx scripts/frp-export.ts <出力のプレフィックス> <ログ…>
// 同じ手札が2枚ある時は、手ごとに訪問数を枚数で割って分ける(ロールアウトは手を1つずつ選ぶため)
import { openSync, writeSync, closeSync, readFileSync, writeFileSync } from "node:fs";
import { newGame, step, legalActions } from "../src/engine/index.ts";
import { actionSemKey } from "../src/ai/puct.ts";
import { frpBoard, frpFeat, FN } from "../src/ai/frp.ts";
const [head, ...files] = process.argv.slice(2), fi = openSync(head + ".id", "w"), fx = openSync(head + ".x", "w"), off: number[] = [0], game: number[] = [];
const id = new Int32Array(5), x = new Float32Array(FN), B = 1 << 16, bi = new Uint16Array(6 * B), bx = new Int16Array(FN * B); let n = 0, tot = 0, gid = 0;
const flush = () => { writeSync(fi, new Uint8Array(bi.buffer, 0, n * 12)); writeSync(fx, new Uint8Array(bx.buffer, 0, n * FN * 2)); n = 0; };
for (const f of files) for (const l of readFileSync(f, "utf8").split("\n")) { if (!l) continue; const r = JSON.parse(l); gid++; const g = newGame(r.teams, r.seed, r.firstSide), pm = new Map<number, [number, number][]>(r.pis);
  for (let i = 0; i < r.actions.length; i++) { const pi = pm.get(i);
    if (pi && g.phase === 0) { const acts = legalActions(g), cnt = new Map<number, number>(pi); if (acts.length > 1) { const keys = acts.map((a) => actionSemKey(g, a)); frpBoard(g);
      acts.forEach((a, j) => { const dup = keys.filter((k) => k === keys[j]).length; frpFeat(g, a, id, x); for (let q = 0; q < 5; q++) bi[6 * n + q] = id[q]; bi[6 * n + 5] = Math.min(65535, Math.round((cnt.get(a) ?? 0) / dup * 16)); for (let q = 0; q < FN; q++) bx[FN * n + q] = Math.round(x[q] * 1024); tot++; if (++n === B) flush(); }); off.push(tot); game.push(gid); } }
    step(g, r.actions[i]); } }
flush(); closeSync(fi); closeSync(fx); writeFileSync(head + ".off", new Uint8Array(Int32Array.from(off).buffer)); writeFileSync(head + ".game", new Uint8Array(Int32Array.from(game).buffer)); console.log({ 局面: game.length, 手: tot, 試合: gid });
