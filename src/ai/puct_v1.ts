// 比べる用の v1(d146b37)。計測が済んだら消す
// Phase 4:Determinized PUCT(SO-ISMCTS。Neon E0 4往復目 [Q2])
// ・1本の木。毎反復ルートで determinize して、木の中では clone せずに破壊的に step する
// ・エッジのキーは手札のインデックスではなく意味(actionSemKey)。同じカードの重複は1本にまとまる
// ・各エッジは N(訪問)・A(合法だった反復数)・W(価値の合計。ルート側から見た値)・P(事前確率)
// ・Progressive Widening:P の上位 K(N)=min(L, 6+⌊2√N⌋) 本だけを候補にする
// ・葉は「今のターンの終わり+相手1ターン」まで policy rollout してから tanh(evaluate/250)
import {
  legalActions, step, pack, aKind, aIndex, aTarget, aChoice, AK, CARDS, effCost, gu, gs, alive, U, S,
  type GameState, type Action, type Side,
} from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";
import { evaluate, DEFAULT_WEIGHTS, type EvalWeights } from "./eval.ts";
import { determinize, type DeterminizeOpts } from "./belief.ts";
import { chooseMulligan } from "./mulligan_v1.ts";

export interface SearchBudget {
  timeMs?: number;
  maxIters?: number;
  cPuct?: number; // 既定 1.4
  rolloutOppTurn?: boolean; // 既定 true
  weights?: EvalWeights;
  seed?: number;
  determinize?: DeterminizeOpts;
  valueScale?: number; // 既定 250
}

export interface Edge {
  key: number;
  n: number;
  a: number;
  w: number;
  p: number;
  child: PuctNode | null;
}
export interface PuctNode {
  n: number;
  edges: Map<number, Edge>;
}
export interface SearchResult {
  action: Action;
  value: number;
  iters: number;
  ms: number;
  root: PuctNode;
}

// ---------- 意味でまとめたエッジキー ----------
function mix(h: number, v: number): number {
  h ^= v & 0xffff; h = Math.imul(h, 16777619);
  h ^= v >>> 16; h = Math.imul(h, 16777619);
  return h;
}
export function actionSemKey(g: GameState, a: Action): number {
  const k = aKind(a);
  let h = mix(2166136261, k);
  if (k === AK.PlayCard) {
    const p = g.players[g.active];
    const c = p.hand[aIndex(a)];
    h = mix(h, c.defId); h = mix(h, c.owner + 1); h = mix(h, effCost(g, g.active as Side, c) + 8);
    h = mix(h, c.usesLeft); h = mix(h, c.bonusDmg); h = mix(h, c.powerPctMod + 1000);
    h = mix(h, aTarget(a) + 1); h = mix(h, aChoice(a));
  } else if (k === AK.Pending) {
    h = mix(h, g.pending!.options[aIndex(a)] + 1);
  } else {
    h = mix(h, a);
  }
  return h >>> 0;
}

// ---------- clone なしの速い点数(事前確率と rollout の方策) ----------
export function actionPrior(g: GameState, a: Action): number {
  const k = aKind(a);
  const p = g.players[g.active];
  if (k === AK.EndTurn) return p.ap > 0 ? -0.5 * p.ap : 0.3;
  if (k === AK.Burst) return 2.5;
  if (k !== AK.PlayCard) return 0;
  const c = p.hand[aIndex(a)];
  const d = CARDS[c.defId];
  const t = aTarget(a);
  let s = 0.6;
  const cost = effCost(g, g.active as Side, c);
  if (cost === 0) s += 0.3;
  if (d.kind === "fate") s += t >= 0 && gu(g, t, U.FateDefId) === 0 ? 1.2 : -1.5;
  else if (d.kind === "keyOrder") s += 0.2;
  if (t >= 0 && (t >> 2) !== g.active && alive(g, t)) {
    // 敵を狙う:弱っている敵ほど良い
    const eff = gu(g, t, U.Hp) + gu(g, t, U.Shield);
    const mx = gu(g, t, U.MaxHp);
    s += 0.8 * (1 - Math.min(1, eff / mx));
    if (eff <= 15) s += 0.8;
    if (gs(g, t, S.Barrier) > 0 && (d.kind === "attack" || d.asAttack)) s -= 0.4;
  }
  if ((d.kind === "attack" || d.asAttack)) s += 0.2;
  return s;
}

// ---------- 木 ----------
const newNode = (): PuctNode => ({ n: 0, edges: new Map() });

interface Cand { a: Action; e: Edge; }

function softmaxInto(xs: number[]): void {
  let mx = -Infinity;
  for (const x of xs) if (x > mx) mx = x;
  let sum = 0;
  for (let i = 0; i < xs.length; i++) { xs[i] = Math.exp(xs[i] - mx); sum += xs[i]; }
  for (let i = 0; i < xs.length; i++) xs[i] /= sum;
}

/** このノードで今合法な手とそのエッジ(無ければ作る)。A を数える */
function candidates(node: PuctNode, g: GameState, acts: Action[]): Cand[] {
  const out: Cand[] = [];
  let fresh = false;
  for (const a of acts) {
    const key = actionSemKey(g, a);
    let e = node.edges.get(key);
    if (!e) { e = { key, n: 0, a: 0, w: 0, p: 0, child: null }; node.edges.set(key, e); fresh = true; }
    if (out.some((x) => x.e === e)) continue; // 同じ意味の手は1本
    out.push({ a, e });
  }
  if (fresh) {
    // 事前確率は、今見えている合法手の中での softmax(新しいエッジが出た時だけ付け直す)
    const ls = out.map((c) => actionPrior(g, c.a));
    softmaxInto(ls);
    for (let i = 0; i < out.length; i++) if (out[i].e.p === 0 || out[i].e.n === 0) out[i].e.p = ls[i];
  }
  for (const c of out) c.e.a++;
  return out;
}

function select(node: PuctNode, cands: Cand[], mine: boolean, cPuct: number): Cand {
  // Progressive Widening:P の上位 K 本
  const K = Math.min(cands.length, 6 + Math.floor(2 * Math.sqrt(node.n)));
  let pool = cands;
  if (K < cands.length) pool = cands.slice().sort((x, y) => y.e.p - x.e.p).slice(0, K);
  let best = pool[0], bestS = -Infinity;
  for (const c of pool) {
    const e = c.e;
    const q = e.n ? (mine ? e.w / e.n : -e.w / e.n) : 0;
    const u = cPuct * e.p * Math.sqrt(e.a) / (1 + e.n);
    const s = q + u;
    if (s > bestS) { bestS = s; best = c; }
  }
  return best;
}

// ---------- rollout ----------
function rolloutPick(g: GameState, acts: Action[], rs: { v: number }): Action {
  if (acts.length === 1) return acts[0];
  const ls = acts.map((a) => actionPrior(g, a) * 2);
  softmaxInto(ls);
  rs.v = nextU32(rs.v);
  let r = (rs.v >>> 0) / 4294967296;
  for (let i = 0; i < acts.length; i++) { r -= ls[i]; if (r <= 0) return acts[i]; }
  return acts[acts.length - 1];
}

function rollout(g: GameState, me: Side, oppTurn: boolean, rs: { v: number }): void {
  // 今のターンの終わりまで。今が自分の番で oppTurn なら相手の1ターンも
  let turnsLeft = g.active === me && oppTurn ? 2 : 1;
  let lastActive = g.active;
  for (let k = 0; k < 120 && g.winner === -1; k++) {
    if (g.phase === 1) { step(g, pack(AK.Mulligan, 0)); continue; }
    const acts = legalActions(g);
    step(g, rolloutPick(g, acts, rs));
    if (g.active !== lastActive) { lastActive = g.active; if (--turnsLeft <= 0) break; }
  }
}

function leafValue(g: GameState, me: Side, w: EvalWeights, scale: number): number {
  if (g.winner === me) return 1;
  if (g.winner === 2) return 0;
  if (g.winner !== -1) return -1;
  return Math.tanh(evaluate(g, me, w) / scale);
}

export function searchPuct(truth: GameState, budget: SearchBudget = {}, reuseRoot?: PuctNode): SearchResult {
  const t0 = performance.now();
  const me = truth.active as Side;
  const cPuct = budget.cPuct ?? 1.4;
  const oppTurn = budget.rolloutOppTurn ?? true;
  const w = budget.weights ?? DEFAULT_WEIGHTS;
  const scale = budget.valueScale ?? 250;
  const timeMs = budget.timeMs ?? (budget.maxIters ? Infinity : 200);
  const maxIters = budget.maxIters ?? Infinity;
  const root = reuseRoot ?? newNode();
  const rs = { v: (budget.seed ?? (truth.turn * 7919 + truth.seq * 31 + 17)) >>> 0 || 1 };
  const path: Edge[] = [];
  const nodes: PuctNode[] = [];
  let iters = 0;
  const rootActs = legalActions(truth);
  if (rootActs.length === 1) return { action: rootActs[0], value: 0, iters: 0, ms: 0, root };
  while (iters < maxIters && (iters & 15 || performance.now() - t0 < timeMs)) {
    rs.v = nextU32(rs.v);
    const g = determinize(truth, me, rs.v, budget.determinize);
    path.length = 0; nodes.length = 0;
    let node = root;
    let value = 0;
    for (let depth = 0; ; depth++) {
      nodes.push(node);
      if (g.winner !== -1) { value = leafValue(g, me, w, scale); break; }
      if (g.phase === 1) { step(g, pack(AK.Mulligan, 0)); continue; } // マリガンは木に入れない(相手の番の時だけ起きる)
      const acts = legalActions(g);
      const cands = candidates(node, g, acts);
      const mine = g.active === me;
      const c = select(node, cands, mine, cPuct);
      path.push(c.e);
      step(g, c.a);
      if (!c.e.child) {
        c.e.child = newNode();
        nodes.push(c.e.child);
        if (g.winner === -1) rollout(g, me, oppTurn, rs);
        value = leafValue(g, me, w, scale);
        break;
      }
      node = c.e.child;
      if (depth > 200) { value = leafValue(g, me, w, scale); break; }
    }
    for (const n of nodes) n.n++;
    for (const e of path) { e.n++; e.w += value; }
    iters++;
  }
  // 一番訪問の多い手(今の盤面で合法なものから)
  let bestA = rootActs[rootActs.length - 1], bestN = -1, bestV = 0;
  for (const a of rootActs) {
    const e = root.edges.get(actionSemKey(truth, a));
    if (e && (e.n > bestN || (e.n === bestN && e.w / Math.max(1, e.n) > bestV))) { bestN = e.n; bestA = a; bestV = e.n ? e.w / e.n : 0; }
  }
  return { action: bestA, value: bestV, iters, ms: performance.now() - t0, root };
}

/** 今打つ1手 */
export function puctMove(g: GameState, budget: SearchBudget = {}): Action {
  if (g.phase === 1) return chooseMulligan(g);
  return searchPuct(g, budget).action;
}
