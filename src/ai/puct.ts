// Phase 4:Determinized PUCT(SO-ISMCTS。Neon E0 4往復目 [Q2])
// ・1本の木。毎反復ルートで determinize して、木の中では clone せずに破壊的に step する
// ・エッジのキーは手札のインデックスではなく意味(actionSemKey)。同じカードの重複は1本にまとまる
// ・各エッジは N(訪問)・W(価値の合計。ルート側から見た値)・logit(actionPrior)。P は毎反復、今合法な手だけで softmax(Neon C0 [Q1] P1・P2)
// ・PUCT の分子は候補の総訪問数の平方根。未訪問の手の Q・Progressive Widening・rollout・scale・マリガンは指定で切り替え(既定は v1 の値。計測は handoff 07:2x)
// ・葉は rollout(既定:葉が自分の番なら自分+相手の2ターン)をしてから tanh(evaluate/scale)
// ・同じ自分のターンの間は木を持ち越す(Tree Reuse。createPuctBot)
import {
  legalActions, step, pack, aKind, aIndex, aTarget, aChoice, AK, CARDS, effCost, gu, gs, alive, unitsOf, U, S, cloneGame,
  type GameState, type Action, type Side,
} from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";
import { evaluate, DEFAULT_WEIGHTS, type EvalWeights } from "./eval.ts";
import { determinize, type DeterminizeOpts } from "./belief.ts";
import { chooseMulligan } from "./mulligan.ts";
import { learnedWinProb, hasLearnedValue, useValueSet } from "./value.ts";
import { findLethal } from "./lethal.ts";

export interface SearchBudget {
  timeMs?: number;
  maxIters?: number;
  cPuct?: number; // 既定 1.4
  rolloutOppTurn?: boolean; // 既定 true
  /** 案A:相手の番の後、自分の番の初めに狂気解放・遅延効果があればその番も rollout(既定 false。計測してから既定を決める) */
  rolloutExtend?: boolean;
  /** rollout の方策:greedy(85% 最善・15% 次点)| softmax(actionPrior×2 の softmax。v1)。既定 softmax */
  rolloutMode?: "greedy" | "softmax";
  /** 未訪問の手の Q:親の平均からいくつ引くか。null なら 0 固定(v1)。既定 null */
  fpuReduction?: number | null;
  /** Progressive Widening:K = base + mul·√N(既定 6・2。Neon C0 の案は 4・1.5) */
  pwBase?: number;
  pwMul?: number;
  /**
   * rollout の長さ:v2(木が相手の番に入っていれば今のターンだけ)| v1(葉が自分の番なら常に自分+相手の2ターン)|
   * v3(ターン境界:EndTurn で手番が移った葉は rollout せずすぐ評価、手番の途中の葉はその手番の終わりまでだけ。相手のターンは木が読む。Carbon B0)。既定 v1
   */
  horizon?: "v1" | "v2" | "v3";
  /**
   * 事前確率と rollout の方策:v1(0コストに加点・行動力を残した EndTurn を強く罰する・rollout で行動力が残っていれば EndTurn しない)|
   * hold(木も rollout も温存を許す。Carbon B0 の1回目。旧に −29 Elo)|
   * tree_hold(木だけ温存を許す=EndTurn の罰を緩め、PW で EndTurn を常に候補に。rollout は v1 の引き締まった方策のまま。0コストの加点はどちらも外す。Carbon B0 の2回目)。既定 tree_hold
   */
  prior?: "v1" | "hold" | "tree_hold";
  /** 葉の価値:hand(ヒューリスティック評価の evaluate)| blend(0.7×学習済み+0.3×ヒューリスティック評価。Neon C0 [Q3])。既定 blend(学習済みが無ければ hand) */
  valueModel?: "hand" | "blend";
  /** マリガン:何ターン目の終わりまで見るか(既定 1。2 は Neon C0 の M1 案) */
  mulliganTurns?: 1 | 2;
  weights?: EvalWeights;
  /** 学習済みの Value の重み:cur(weights.ts)| prev(1つ前。新旧の比較用)。既定 cur */
  valueSet?: "cur" | "prev";
  /** 自己対戦用:ルートの事前確率に混ぜるノイズの割合 ε(Dirichlet α=1。既定 0。Carbon B0:0.25) */
  rootNoise?: number;
  seed?: number;
  determinize?: DeterminizeOpts;
  valueScale?: number; // 既定 250
  /** 解放ターンのリーサル探索(lethal.ts)を PUCT の前に回す(既定 false。SPRT で決める) */
  lethal?: boolean;
}

export interface Edge {
  key: number;
  n: number;
  w: number;
  logit: number;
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
  /** 選んだ手の子(同じターンの次の手で reuseRoot に渡す) */
  child: PuctNode | null;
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
    h = mix(h, c.defId); h = mix(h, c.origDefId); h = mix(h, c.flags); h = mix(h, c.buriedPain); h = mix(h, c.buriedPainSide + 1); h = mix(h, c.owner + 1); h = mix(h, effCost(g, g.active as Side, c) + 8);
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
// 今の探索の設定(searchPuct の初めに決める)。treeMode:木の事前確率、rollMode:rollout の方策、looseRoll:rollout も温存を許す(hold)
let treeMode = 0, rollMode = 0, looseRoll = false;
/** ロールアウトの手の選び方を差し替える(学習した Fast Rollout Policy)。null なら手書きの方策 */
export type RollPick = (g: GameState, acts: Action[], rs: { v: number }) => Action;
/** mode:0=v1、1=温存を許す(EndTurn の罰を緩め、0コストの加点なし)、2=0コストの加点だけ外す */
export function actionPrior(g: GameState, a: Action, mode = 0): number {
  const k = aKind(a);
  const p = g.players[g.active];
  if (k === AK.EndTurn) return p.ap > 0 ? (mode === 1 ? -0.15 : -0.5) * p.ap : 0.3;
  if (k === AK.Burst) return 2.5;
  if (k !== AK.PlayCard) return 0;
  const c = p.hand[aIndex(a)];
  const d = CARDS[c.defId];
  const t = aTarget(a);
  let s = 0.6;
  const cost = effCost(g, g.active as Side, c);
  if (cost === 0 && mode === 0) s += 0.3;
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

interface Cand { a: Action; e: Edge; p: number; }

/** このノードで今合法な手とそのエッジ(無ければ作る)。P は今合法な手だけで softmax(常に ΣP=1) */
function candidates(node: PuctNode, g: GameState, acts: Action[]): Cand[] {
  const out: Cand[] = [];
  for (const a of acts) {
    const key = actionSemKey(g, a);
    let e = node.edges.get(key);
    if (!e) { e = { key, n: 0, w: 0, logit: 0, child: null }; node.edges.set(key, e); }
    let dup = false;
    for (const x of out) if (x.e === e) { dup = true; break; } // 同じ意味の手は1本
    // actionPrior は盤面しだい(決定化ごとに変わる)なので、毎反復その盤面で計算する(Neon C0 2往復目)
    if (!dup) { e.logit = actionPrior(g, a, treeMode); out.push({ a, e, p: 0 }); }
  }
  let mx = -Infinity;
  for (const c of out) if (c.e.logit > mx) mx = c.e.logit;
  let sum = 0;
  for (const c of out) { c.p = Math.exp(c.e.logit - mx); sum += c.p; }
  for (const c of out) c.p /= sum;
  return out;
}

interface SelOpts { cPuct: number; fpuR: number | null; pwBase: number; pwMul: number; }

/** ルートのノイズ:エッジごとに1回だけ引いた指数分布の値(正規化すると Dirichlet α=1)を、今合法な手で正規化して混ぜる */
function mixRootNoise(cands: Cand[], noise: Map<number, number>, eps: number, rs: { v: number }) {
  let tot = 0;
  for (const c of cands) {
    let x = noise.get(c.e.key);
    if (x === undefined) { rs.v = nextU32(rs.v); x = -Math.log(((rs.v >>> 0) + 1) / 4294967297); noise.set(c.e.key, x); }
    tot += x;
  }
  for (const c of cands) c.p = (1 - eps) * c.p + (eps * noise.get(c.e.key)!) / tot;
}
function select(node: PuctNode, cands: Cand[], mine: boolean, o: SelOpts): Cand {
  const cPuct = o.cPuct;
  // Progressive Widening:P の上位 K 本
  const K = Math.min(cands.length, o.pwBase + Math.floor(o.pwMul * Math.sqrt(node.n)));
  let pool = cands;
  if (K < cands.length) {
    pool = cands.slice().sort((x, y) => y.p - x.p).slice(0, K);
    // hold:EndTurn は常に候補に残す(手札が多い時に温存の選択肢が枝刈りされないように。Carbon B0)
    if (treeMode === 1) { const end = cands.find((c) => aKind(c.a) === AK.EndTurn); if (end && !pool.includes(end)) pool.push(end); }
  }
  let sumN = 0, sumW = 0;
  for (const c of pool) { sumN += c.e.n; sumW += c.e.w; }
  const parentQ = sumN > 0 ? (mine ? sumW / sumN : -sumW / sumN) : 0;
  const fpu = sumN > 0 && o.fpuR !== null ? parentQ - o.fpuR : 0;
  const sqrtN = Math.sqrt(Math.max(1, sumN));
  let best = pool[0], bestS = -Infinity;
  for (const c of pool) {
    const e = c.e;
    const q = e.n ? (mine ? e.w / e.n : -e.w / e.n) : fpu;
    const s = q + cPuct * c.p * sqrtN / (1 + e.n);
    if (s > bestS) { bestS = s; best = c; }
  }
  return best;
}

// ---------- rollout ----------
function softmaxInto(xs: number[]): void {
  let mx = -Infinity;
  for (const x of xs) if (x > mx) mx = x;
  let sum = 0;
  for (let i = 0; i < xs.length; i++) { xs[i] = Math.exp(xs[i] - mx); sum += xs[i]; }
  for (let i = 0; i < xs.length; i++) xs[i] /= sum;
}

function rolloutPickSoftmax(g: GameState, acts: Action[], rs: { v: number }): Action {
  if (acts.length === 1) return acts[0];
  const ls = acts.map((a) => actionPrior(g, a, rollMode) * (looseRoll ? 1 : 2));
  softmaxInto(ls);
  rs.v = nextU32(rs.v);
  let r = (rs.v >>> 0) / 4294967296;
  for (let i = 0; i < acts.length; i++) { r -= ls[i]; if (r <= 0) return acts[i]; }
  return acts[acts.length - 1];
}

function rolloutPick(g: GameState, acts: Action[], rs: { v: number }): Action {
  // 貪欲(85% 最善・15% 次点)。他に打てる手があれば行動力を残して終わらない(Neon C0 [Q2])
  if (acts.length === 1) return acts[0];
  const ap = g.players[g.active].ap;
  let best = acts[0], bestS = -Infinity, second = acts[0], secondS = -Infinity;
  for (const a of acts) {
    if (aKind(a) === AK.EndTurn && ap > 0 && !looseRoll) continue;
    const s = actionPrior(g, a, rollMode);
    if (s > bestS) { second = best; secondS = bestS; best = a; bestS = s; }
    else if (s > secondS) { second = a; secondS = s; }
  }
  if (bestS === -Infinity) return acts[acts.length - 1];
  rs.v = nextU32(rs.v);
  return (rs.v & 255) < 38 && secondS > -Infinity ? second : best;
}

/** 自分の番の初めに、狂気解放できる味方がいるか・自分の遅延効果があるか(Neon C0 [Q4] 案A) */
function burstReady(g: GameState, me: Side): boolean {
  for (const u of unitsOf(me)) if (alive(g, u) && gu(g, u, U.Madness) >= 100) return true;
  for (const d of g.delayed) if (d.side === me) return true;
  return false;
}

function rollout(g: GameState, me: Side, oppTurn: boolean, rootTurn: number, extend: boolean, soft: boolean, rs: { v: number }, pick?: RollPick): void {
  // 今のターンの終わりまで。木がまだ相手の番に入っていない(ルートと同じ自分のターン)なら相手の1ターンも。
  // extend:相手の番が終わって自分の番の初めに狂気解放・遅延効果があれば、その自分の番も(ターンをまたぐ準備の帰結を見る)
  const two = g.active === me && oppTurn && (rootTurn < 0 || g.turn <= rootTurn);
  let turnsLeft = two ? 2 : 1;
  let extended = false;
  let lastActive = g.active;
  for (let k = 0; k < 180 && g.winner === -1; k++) {
    if (g.phase === 1) { step(g, pack(AK.Mulligan, 0)); continue; }
    const acts = legalActions(g);
    step(g, pick ? pick(g, acts, rs) : soft ? rolloutPickSoftmax(g, acts, rs) : rolloutPick(g, acts, rs));
    if (g.active !== lastActive) {
      lastActive = g.active;
      if (--turnsLeft <= 0) {
        if (two && extend && !extended && g.active === me && burstReady(g, me)) { extended = true; turnsLeft = 1; continue; }
        break;
      }
    }
  }
}

let blendValue = false;
function leafValue(g: GameState, me: Side, w: EvalWeights, scale: number): number {
  if (g.winner === me) return 1;
  if (g.winner === 2) return 0;
  if (g.winner !== -1) return -1;
  const h = Math.tanh(evaluate(g, me, w) / scale);
  if (!blendValue) return h;
  return 0.7 * (2 * learnedWinProb(g, me) - 1) + 0.3 * h;
}

/**
 * 診断用(netpuct.ts の葉):今の既定のロールアウト(自分+相手の2ターン)を g の上で回し、今の CPU と同じ葉の価値を返す。
 * evalEnd を渡すと、回し終えた盤面の価値をその関数で出す
 */
export function rolloutValue(g: GameState, me: Side, rs: { v: number }, evalEnd?: (g: GameState) => number, pick?: RollPick): number {
  blendValue = hasLearnedValue; useValueSet("cur"); rollMode = 2; looseRoll = false;
  rollout(g, me, true, -1, false, true, rs, pick);
  if (evalEnd && g.winner === -1) return evalEnd(g);
  return leafValue(g, me, DEFAULT_WEIGHTS, 250);
}

/** 今の既定のロールアウトの方策で、side の n ターン目の始めまで進める(マリガンの評価用) */
export function rolloutToTurn(g: GameState, side: Side, n: number, rs: { v: number }, pick?: RollPick): void {
  rollMode = 2; looseRoll = false;
  for (let k = 0; k < 400 && g.winner === -1 && !(g.phase === 0 && g.active === side && g.players[side].turnsTaken >= n); k++) { const acts = legalActions(g); step(g, pick ? pick(g, acts, rs) : rolloutPickSoftmax(g, acts, rs)); }
}

export function searchPuct(truth: GameState, budget: SearchBudget = {}, reuseRoot?: PuctNode): SearchResult {
  const t0 = performance.now();
  const me = truth.active as Side;
  // 既定は v1 の値(Neon C0 の値はミラー 60〜100試合で v1 を上回らなかった:handoff 07:2x)
  const sel: SelOpts = { cPuct: budget.cPuct ?? 1.4, fpuR: budget.fpuReduction === undefined ? null : budget.fpuReduction, pwBase: budget.pwBase ?? 6, pwMul: budget.pwMul ?? 2 };
  // 既定は blend(SPRT でヒューリスティック評価に W29 L10・LLR 3.06 で採用。2026-12-14 08:5x)
  blendValue = (budget.valueModel ?? "blend") === "blend" && hasLearnedValue;
  useValueSet(budget.valueSet ?? "cur");
  const soft = (budget.rolloutMode ?? "softmax") === "softmax";
  // 既定は tree_hold(v5 で学び直した Value と合わせて旧〈v1・1つ前の重み〉に:ランダム編成 51.3%・環境デッキ 54.0%〈Elo +28、95% +2〜+54〉。2026-12-14 21:3x)
  const pr = budget.prior ?? "tree_hold";
  treeMode = pr === "v1" ? 0 : 1;
  rollMode = pr === "hold" ? 1 : pr === "tree_hold" ? 2 : 0;
  looseRoll = pr === "hold";
  const horizon = budget.horizon ?? "v1";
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
  const eps = budget.rootNoise ?? 0;
  const noise = new Map<number, number>();
  const ns = { v: (rs.v ^ 0x5bd1e995) >>> 0 || 1 };
  if (rootActs.length === 1) return { action: rootActs[0], value: 0, iters: 0, ms: 0, root, child: root.edges.get(actionSemKey(truth, rootActs[0]))?.child ?? null };
  while (iters < maxIters && (iters & 15 || performance.now() - t0 < timeMs)) {
    rs.v = nextU32(rs.v);
    const g = determinize(truth, me, rs.v, budget.determinize);
    path.length = 0; nodes.length = 0;
    let node = root;
    let value = 0;
    for (let depth = 0; ; depth++) {
      if (g.phase === 1) { step(g, pack(AK.Mulligan, 0)); continue; } // マリガンは木に入れない
      nodes.push(node);
      if (g.winner !== -1) { value = leafValue(g, me, w, scale); break; }
      const acts = legalActions(g);
      const cands = candidates(node, g, acts);
      if (eps > 0 && depth === 0) mixRootNoise(cands, noise, eps, ns);
      const mine = g.active === me;
      const c = select(node, cands, mine, sel);
      path.push(c.e);
      const before = g.active;
      step(g, c.a);
      if (!c.e.child) {
        c.e.child = newNode();
        nodes.push(c.e.child);
        if (g.winner === -1) {
          // v3:手番が移った(EndTurn など)葉はそのまま評価。手番の途中ならその手番の終わりまでだけ rollout
          if (horizon === "v3") { if (g.active === before) rollout(g, me, false, truth.turn, false, soft, rs); }
          else rollout(g, me, oppTurn, horizon === "v1" ? -1 : truth.turn, budget.rolloutExtend ?? false, soft, rs);
        }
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
  let bestA = rootActs[rootActs.length - 1], bestN = -1, bestV = 0, bestE: Edge | null = null;
  for (const a of rootActs) {
    const e = root.edges.get(actionSemKey(truth, a));
    if (e && (e.n > bestN || (e.n === bestN && e.w / Math.max(1, e.n) > bestV))) { bestN = e.n; bestA = a; bestV = e.n ? e.w / e.n : 0; bestE = e; }
  }
  return { action: bestA, value: bestV, iters, ms: performance.now() - t0, root, child: bestE?.child ?? null };
}

/** 今打つ1手(木を持ち越さない) */
export function puctMove(g: GameState, budget: SearchBudget = {}): Action {
  if (g.phase === 1) return chooseMulligan(g, { turns: budget.mulliganTurns ?? 1 });
  if (budget.lethal) { const line = findLethal(g, { determinize: budget.determinize }); if (line) return line[0]; }
  return searchPuct(g, budget).action;
}

export interface PuctBotOpts extends SearchBudget {
  /** 1ターンの思考時間の上限(ms)。残りを手数の見込みで割って1手に配る */
  turnMs?: number;
  /** 自己対戦のログ用:通算ターンがこれ以下の間は、ルートの訪問数に比例して手を選ぶ(展開の偏りを防ぐ。Neon C0 2往復目 [Q3]) */
  sampleTurns?: number;
  /** 自己対戦のログ用:ルートの訪問分布 π を受け取る([手, 訪問数] の組。Policy の学習の教師。Carbon B0) */
  onRoot?: (g: GameState, pi: [Action, number][]) => void;
}

/**
 * この手で引く・ランダムが起きるか(山札が減る・乱数が進む)。起きるなら Tree Reuse をやめる:
 * 子の訪問の記録は「引いた物が違う決定化の世界」の物なので、確定した手札で木を作り直す(Carbon B0)。
 * 引いた・乱数が進んだという事実だけを見る(中身は見ない)
 */
export function revealsInfo(g: GameState, a: Action): boolean {
  const g2 = cloneGame(g);
  const d0 = g2.players[0].deck.length, d1 = g2.players[1].deck.length, r0 = g2.rng;
  step(g2, a);
  return g2.rng !== r0 || g2.players[0].deck.length < d0 || g2.players[1].deck.length < d1;
}

/** 同じ自分のターンの間は木を持ち越す CPU(Tree Reuse)。対局ごとに1つ作る */
export function createPuctBot(opts: PuctBotOpts = {}) {
  let reuse: PuctNode | null = null, turn = -1, side = -1, used = 0;
  const rs = { v: ((opts.seed ?? 12345) * 2654435761) >>> 0 || 1 };
  return (g: GameState): Action => {
    if (g.phase === 1) return chooseMulligan(g, { turns: opts.mulliganTurns ?? 1 });
    if (g.turn !== turn || g.active !== side) { reuse = null; turn = g.turn; side = g.active; used = 0; }
    if (opts.lethal) {
      const t0 = performance.now();
      const line = findLethal(g, { determinize: opts.determinize });
      used += performance.now() - t0;
      if (line) { reuse = null; return line[0]; }
    }
    let timeMs = opts.timeMs ?? (opts.maxIters ? Infinity : 200);
    if (opts.turnMs) {
      const left = Math.max(0, opts.turnMs - used);
      const est = Math.max(2, g.players[g.active].hand.length * 0.6);
      timeMs = Math.min(timeMs, Math.max(Math.min(50, left), left / est));
      if (!Number.isFinite(timeMs)) timeMs = 200;
    }
    const r = searchPuct(g, { ...opts, timeMs }, reuse ?? undefined);
    used += r.ms;
    reuse = r.child;
    if (opts.onRoot && r.iters > 0) opts.onRoot(g, legalActions(g).map((a) => [a, r.root.edges.get(actionSemKey(g, a))?.n ?? 0] as [Action, number]));
    if (opts.sampleTurns && g.turn <= opts.sampleTurns && r.iters > 0) {
      const acts = legalActions(g);
      const keys = acts.map((a) => actionSemKey(g, a));
      // 同じ意味の手(同じキャラの「攻撃」2枚など)は1つのエッジなので、1回だけ数える(Carbon E1)
      const ns = keys.map((k, i) => (keys.indexOf(k) === i ? r.root.edges.get(k)?.n ?? 0 : 0));
      const tot = ns.reduce((x, y) => x + y, 0);
      if (tot > 0) {
        rs.v = nextU32(rs.v);
        let x = ((rs.v >>> 0) / 4294967296) * tot;
        for (let i = 0; i < acts.length; i++) {
          x -= ns[i];
          if (x < 0) { reuse = revealsInfo(g, acts[i]) ? null : r.root.edges.get(actionSemKey(g, acts[i]))?.child ?? null; return acts[i]; }
        }
      }
    }
    if (reuse && revealsInfo(g, r.action)) reuse = null;
    return r.action;
  };
}
