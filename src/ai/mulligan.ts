// マリガン CPU(Neon E0 4往復目 [Q5]・C0 [Q1] M1〜M3)
// 最初の5枚の戻し方 32通りそれぞれで、引き直しを K 回試し、自分の2ターン目の終わりの盤面(軽いビーム)の平均で選ぶ
// (1ターン目だけだとコスト4以上の切り札を必ず戻してしまう:M1)。
// 戻し方どうしは同じシードの組を使う(比べる時のぶれを減らす)。残す札が同じになる戻し方は1回だけ計算する(M3)
import { legalActions, step, aKind, AK, pack, type GameState, type Action, type Side } from "../engine/index.ts";
import { evaluate } from "./eval.ts";
import { nextU32 } from "../engine/rng.ts";
import { determinize } from "./belief.ts";
import { chooseTurnBeam } from "./beam.ts";
import { actionPrior } from "./puct.ts";

export interface MulliganOpts {
  samples?: number; // 既定 8
  width?: number; // 既定 4
  maxDepth?: number; // 既定 10
  seed?: number;
  turns?: 1 | 2; // 何ターン目の終わりまで見るか(既定 2)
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
  const turns = opts.turns ?? 2;
  const width = opts.width ?? 4, maxDepth = opts.maxDepth ?? 10;
  const hand = truth.players[me].hand;
  const seen = new Map<string, number>();
  let bestM = 0, bestV = -Infinity;
  for (let m = 0; m < 1 << n; m++) {
    const kept = hand.slice(0, n).filter((_, i) => !(m & (1 << i))).map((c) => `${c.defId}:${c.owner}:${c.costMod}`).sort().join(",");
    let v = seen.get(kept);
    if (v === undefined) {
      let sum = 0;
      for (const sd of seeds) {
        const g = determinize(truth, me, sd);
        step(g, pack(AK.Mulligan, m));
        if (g.phase === 1) step(g, pack(AK.Mulligan, 0)); // 相手のマリガン(仮に戻さない)
        const rs = { v: sd ^ 0x9e3779b9 };
        let score = 0;
        for (let t = 0; t < turns; t++) {
          if (g.winner === -1 && g.active !== me) quickTurn(g, rs);
          if (g.winner !== -1) break;
          const r = chooseTurnBeam(g, { width, maxDepth, seed: sd + t, skipDeterminize: true });
          score = r.score;
          if (t + 1 < turns) { Object.assign(g, r.state); }
        }
        sum += g.winner !== -1 ? evaluate(g, me) : score;
      }
      v = sum / K;
      seen.set(kept, v);
    }
    if (v > bestV) { bestV = v; bestM = m; }
  }
  return pack(AK.Mulligan, bestM);
}

void aKind;
