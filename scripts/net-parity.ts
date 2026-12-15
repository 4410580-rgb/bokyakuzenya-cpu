// TypeScript の推論と学習側(JAX)の推論が同じ値になるかを確かめるための出力。npx tsx scripts/net-parity.ts <重み.bin> <ログ> <出力.json>(net-export.ts の頭の局面と同じ順)
import { readFileSync, writeFileSync } from "node:fs";
import { newGame, step, legalActions } from "../src/engine/index.ts";
import { actionSemKey } from "../src/ai/puct.ts";
import { encode, evalNet, actionLogit, loadNet, newEnc, newPosition } from "../src/ai/net.ts";
const [w, log, out] = process.argv.slice(2);
const b = readFileSync(w), net = loadNet(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))), e = newEnc(), R: unknown[] = [];
for (const l of readFileSync(log, "utf8").split("\n").slice(0, 12)) {
  const r = JSON.parse(l), g = newGame(r.teams, r.seed, r.firstSide), has = new Set(r.pis.map((x: number[]) => x[0]));
  for (let i = 0; i < r.actions.length; i++) {
    if (has.has(i) && g.phase === 0) { const acts = legalActions(g); if (acts.length > 1) { encode(g, e); newPosition(); const q = evalNet(net, e), s = new Set<number>(), L: number[] = []; for (const a of acts) { const k = actionSemKey(g, a); if (s.has(k)) continue; s.add(k); L.push(actionLogit(net, q.ctx, g, a)); } R.push([q.v, L]); } }
    step(g, r.actions[i]);
  }
}
writeFileSync(out, JSON.stringify(R)); console.log(R.length);
