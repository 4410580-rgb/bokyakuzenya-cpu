// ロールアウトの無い PUCT(Carbon E0 2026-12-15)。葉は Policy-Value Network(net.ts)1回だけで評価する。
// puct.ts と同じ所:毎反復ルートで determinize・意味のエッジキー・同じターンの Tree Reuse(引いた・乱数が進んだ時は作り直す)
// 違う所:ロールアウトなし・手書きの Prior と評価のブレンドなし・Progressive Widening なし・FPU は親の平均 − 0.15(ルートは − 0.05)
import { legalActions, step, type GameState, type Action, type Side } from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";
import { determinize, type DeterminizeOpts } from "./belief.ts";
import { chooseMulligan } from "./mulligan.ts";
import { actionSemKey, revealsInfo, rolloutValue } from "./puct.ts";
import { evaluate } from "./eval.ts";
import { actionLogit, encode, evalNet, newEnc, newPosition, type Net, type NodeCtx } from "./net.ts";

export interface NetBotOpts {
  net: Net;
  timeMs?: number; maxIters?: number;
  cPuct?: number; // 既定 1.4
  fpu?: number; fpuRoot?: number; // 既定 0.15・0.05
  mulliganTurns?: 1 | 2; // 既定 1
  rootNoise?: number; // 既定 0(自己対戦で 0.25)
  seed?: number;
  determinize?: DeterminizeOpts;
  /** 手が1つしか無い局面(行動力を使い切った後の終了など)は評価せずに進める。学習データに無い局面のため(Carbon E0 2往復目)。既定 false */
  skipForced?: boolean;
  /** 診断用:葉の価値に、今の CPU のヒューリスティック評価 tanh(evaluate/250) を混ぜる割合。既定 0 */
  evalBlend?: number;
  /** 診断用:Policy の温度(大きいほど均等に近い)。既定 1 */
  policyTemp?: number;
  /** 診断用:葉で今の CPU のロールアウトを回す。old = 価値も今の CPU(線形+ヒューリスティック)、net = 回し終えた盤面をネットワークで評価 */
  roll?: "old" | "net";
  /** 診断用:集計を受け取る入れ物 */
  stats?: NetStats;
}
export interface NetStats { iters: number; depth: number; forced: number; crossed: number; legal: number }
interface Edge { key: number; n: number; w: number; logit: number; child: Node | null }
interface Node { ctx: NodeCtx; n: number; edges: Map<number, Edge> }
export interface NetSearchResult { action: Action; value: number; iters: number; ms: number; root: Node; child: Node | null }

const enc = newEnc();
const PM = new Float64Array(256), PE: Edge[] = [], PA: Action[] = [];

function makeNode(net: Net, g: GameState): { node: Node; v: number } {
  encode(g, enc);
  const r = evalNet(net, enc);
  return { node: { ctx: r.ctx, n: 0, edges: new Map() }, v: r.v };
}

export function searchNet(truth: GameState, o: NetBotOpts, reuse?: Node | null): NetSearchResult {
  const t0 = performance.now(), me = truth.active as Side, net = o.net;
  const cPuct = o.cPuct ?? 1.4, fpu = o.fpu ?? 0.15, fpuRoot = o.fpuRoot ?? 0.05;
  const timeMs = o.timeMs ?? (o.maxIters ? Infinity : 200), maxIters = o.maxIters ?? Infinity;
  const acts0 = legalActions(truth);
  // ルートの文脈は、本当の盤面(自分の情報と公開の情報だけ)で取り直す
  const fresh = makeNode(net, truth);
  const root: Node = reuse ?? fresh.node;
  if (acts0.length === 1) return { action: acts0[0], value: fresh.v, iters: 0, ms: 0, root, child: root.edges.get(actionSemKey(truth, acts0[0]))?.child ?? null };
  let rs = (o.seed ?? (truth.turn * 7919 + truth.seq * 31 + 17)) >>> 0 || 1;
  const itemp = 1 / (o.policyTemp ?? 1);
  const eps = o.rootNoise ?? 0, noise = new Map<number, number>();
  let ns = (rs ^ 0x5bd1e995) >>> 0 || 1;
  const path: Edge[] = [], nodes: Node[] = [];
  const rv = { v: 1 };
  let iters = 0;
  while (iters < maxIters && (iters & 7 || performance.now() - t0 < timeMs)) {
    rs = nextU32(rs);
    const g = determinize(truth, me, rs, o.determinize);
    path.length = 0; nodes.length = 0;
    let node = root, value = 0;
    for (let depth = 0; ; depth++) {
      nodes.push(node);
      if (g.winner !== -1 || depth > 200) { value = g.winner === me ? 1 : g.winner === 2 || g.winner === -1 ? 0 : -1; break; }
      const acts = legalActions(g), mine = g.active === me;
      newPosition();
      let m = 0, mx = -Infinity, sumN = 0, sumW = 0;
      for (const a of acts) {
        const key = actionSemKey(g, a);
        let e = node.edges.get(key);
        if (!e) { e = { key, n: 0, w: 0, logit: actionLogit(net, node.ctx, g, a), child: null }; node.edges.set(key, e); }
        let dup = false;
        for (let i = 0; i < m; i++) if (PE[i] === e) { dup = true; break; }
        if (dup) continue;
        PE[m] = e; PA[m] = a; if (e.logit > mx) mx = e.logit; sumN += e.n; sumW += e.w; m++;
      }
      let tot = 0;
      for (let i = 0; i < m; i++) tot += PM[i] = Math.exp((PE[i].logit - mx) * itemp);
      for (let i = 0; i < m; i++) PM[i] /= tot;
      if (eps > 0 && depth === 0) {
        let nt = 0;
        for (let i = 0; i < m; i++) { let x = noise.get(PE[i].key); if (x === undefined) { ns = nextU32(ns); x = -Math.log((ns + 1) / 4294967297); noise.set(PE[i].key, x); } nt += x; }
        for (let i = 0; i < m; i++) PM[i] = (1 - eps) * PM[i] + (eps * noise.get(PE[i].key)!) / nt;
      }
      const pq = sumN ? (mine ? sumW : -sumW) / sumN : 0, f = sumN ? pq - (depth ? fpu : fpuRoot) : 0, sq = cPuct * Math.sqrt(Math.max(1, sumN));
      let b = 0, bs = -Infinity;
      for (let i = 0; i < m; i++) { const e = PE[i], q = e.n ? (mine ? e.w : -e.w) / e.n : f, s = q + (sq * PM[i]) / (1 + e.n); if (s > bs) { bs = s; b = i; } }
      const e = PE[b];
      path.push(e);
      step(g, PA[b]);
      if (o.skipForced) for (let k = 0; k < 20 && g.winner === -1; k++) { const f = legalActions(g); if (f.length !== 1) break; step(g, f[0]); }
      if (g.winner !== -1) { value = g.winner === me ? 1 : g.winner === 2 ? 0 : -1; break; }
      if (!e.child) { const r = makeNode(net, g); e.child = r.node; nodes.push(r.node); value = g.active === me ? r.v : -r.v;
        if (o.roll) { rv.v = nextU32(rs) || 1; value = rolloutValue(g, me, rv, o.roll === "net" ? (q) => { encode(q, enc); const x = evalNet(net, enc).v; return q.active === me ? x : -x; } : undefined); }
        if (o.evalBlend) value = (1 - o.evalBlend) * value + o.evalBlend * Math.tanh(evaluate(g, me) / 250);
        if (o.stats) { const z = o.stats, l = legalActions(g).length; z.iters++; z.depth += path.length; if (l === 1) z.forced++; if (g.turn !== truth.turn) z.crossed++; z.legal += l; }
        break;
      }
      node = e.child;
    }
    for (const n of nodes) n.n++;
    for (const e of path) { e.n++; e.w += value; }
    iters++;
  }
  let bestA = acts0[acts0.length - 1], bestN = -1, bestV = 0, bestE: Edge | null = null;
  for (const a of acts0) { const e = root.edges.get(actionSemKey(truth, a)); if (e && (e.n > bestN || (e.n === bestN && e.w / Math.max(1, e.n) > bestV))) { bestN = e.n; bestA = a; bestV = e.n ? e.w / e.n : 0; bestE = e; } }
  return { action: bestA, value: bestV, iters, ms: performance.now() - t0, root, child: bestE?.child ?? null };
}

/** 同じ自分のターンの間は木を持ち越す CPU。対局ごとに1つ作る */
export function createNetBot(o: NetBotOpts) {
  let reuse: Node | null = null, turn = -1, side = -1;
  return (g: GameState): Action => {
    if (g.phase === 1) return chooseMulligan(g, { turns: o.mulliganTurns ?? 1 });
    if (g.turn !== turn || g.active !== side) { reuse = null; turn = g.turn; side = g.active; }
    const r = searchNet(g, o, reuse);
    reuse = r.child && !revealsInfo(g, r.action) ? r.child : null;
    return r.action;
  };
}

