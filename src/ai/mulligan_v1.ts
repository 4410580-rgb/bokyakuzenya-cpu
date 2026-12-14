// 比べる用の v1(d146b37)。計測が済んだら消す
// マリガン CPU(Neon E0 4往復目 [Q5])
// 最初の5枚の戻し方 32通りそれぞれで、引き直しを K 回試し、自分の1ターン目の終わりの盤面(軽いビーム)の平均で選ぶ。
// 戻し方どうしは同じシードの組を使う(比べる時のぶれを減らす)
import { legalActions, step, aKind, AK, pack, type GameState, type Action, type Side } from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";
import { determinize } from "./belief.ts";
import { chooseTurnBeam } from "./beam_v1.ts";
import { actionPrior } from "./puct_v1.ts";

export interface MulliganOpts {
  samples?: number; // 既定 8
  width?: number; // 既定 4
  maxDepth?: number; // 既定 10
  seed?: number;
}

function quickTurn(g: GameState, rs: { v: number }) {
  // 相手の1ターン目:clone なしの方策で速く進める
  const side = g.active;
  for (let k = 0; k < 60 && g.winner === -1 && g.active === side; k++) {
    const acts = legalActions(g);
    let best = acts[acts.length - 1], bs = -Infinity;
    for (const a of acts) {
      rs.v = nextU32(rs.v);
      const s = actionPrior(g, a) + (rs.v >>> 0) / 4294967296; // 少し揺らす
      if (s > bs) { bs = s; best = a; }
    }
    step(g, best);
  }
}

export function chooseMulligan(truth: GameState, opts: MulliganOpts = {}): Action {
  const me = truth.active as Side;
  const n = Math.min(5, truth.players[me].hand.length);
  const K = opts.samples ?? 8;
  const seeds: number[] = [];
  let s = (opts.seed ?? (truth.seq * 2654435761 + 12345)) >>> 0 || 1;
  for (let k = 0; k < K; k++) { s = nextU32(s); seeds.push(s); }
  let bestM = 0, bestV = -Infinity;
  for (let m = 0; m < 1 << n; m++) {
    let sum = 0;
    for (const sd of seeds) {
      const g = determinize(truth, me, sd);
      step(g, pack(AK.Mulligan, m));
      if (g.phase === 1) step(g, pack(AK.Mulligan, 0)); // 相手のマリガン(仮に戻さない)
      const rs = { v: sd ^ 0x9e3779b9 };
      if (g.active !== me) quickTurn(g, rs);
      if (g.winner !== -1 || g.active !== me) continue;
      sum += chooseTurnBeam(g, { width: opts.width ?? 4, maxDepth: opts.maxDepth ?? 10, seed: sd }).score;
    }
    const v = sum / K;
    if (v > bestV) { bestV = v; bestM = m; }
  }
  return pack(AK.Mulligan, bestM);
}

void aKind;
