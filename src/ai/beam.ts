// Phase 2:自分のターン終了までのビームサーチ(Neon E0 3往復目 [Q3])
// 見えない情報(山札の順番・乱数)を知らないよう、探索用のクローンでは山札をシャッフルし直し、乱数を CPU 自身のシードに替える
import {
  cloneGame, legalActions, step, aKind, AK, CARDS, pack, type GameState, type Action, type Side,
} from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";
import { evaluate, DEFAULT_WEIGHTS, type EvalWeights } from "./eval.ts";
import { determinize } from "./belief.ts";

export interface BeamOpts {
  width?: number;
  maxDepth?: number;
  weights?: EvalWeights;
  seed?: number;
  /** 既に決定化したクローンを渡す時(マリガンの評価など)。二重に determinize しない */
  skipDeterminize?: boolean;
}

export interface BeamResult {
  actions: Action[];
  score: number;
  nodes: number;
  /** 一番良かった手順でターンを終えた後の盤面(探索用のクローン) */
  state: GameState;
}

interface Node {
  g: GameState;
  actions: Action[];
  score: number;
}

// ---- 盤面のハッシュ(手札の並び順には依らない) ----
function mix(h: number, v: number): number {
  h ^= v & 0xffff; h = Math.imul(h, 16777619);
  h ^= v >>> 16; h = Math.imul(h, 16777619);
  return h;
}
export function stateKey(g: GameState): string {
  let a = 2166136261, b = 0x9e3779b9;
  for (let i = 0; i < g.u.length; i++) a = mix(a, g.u[i]);
  for (let i = 0; i < g.st.length; i++) b = mix(b, g.st[i] + i);
  const p = g.players[g.active];
  a = mix(a, p.ap); a = mix(a, p.apMax); a = mix(a, p.cardsPlayed); a = mix(a, p.attacksPlayed); a = mix(a, p.deck.length);
  // ターンをまたぐ準備(環行・ラモンナの狂気解放は前のターンの最後のスキルを拾う):順番が違えば別の盤面(Neon C0 [Q4])
  a = mix(a, p.lastSkillDefId); a = mix(a, p.skillsPlayed); a = mix(a, p.apSpentThisTurn); const sh = p.skillHistory;
  a = mix(a, sh.length ? sh[sh.length - 1] : 0); a = mix(a, sh.length > 1 ? sh[sh.length - 2] : 0); // 狂気解放が拾う直近2件(Carbon B0)
  let sum = 0, xor = 0;
  for (const c of p.hand) {
    let h = 2166136261;
    h = mix(h, c.defId); h = mix(h, c.owner + 1); h = mix(h, c.costMod + 64); h = mix(h, c.phantomDisc);
    h = mix(h, c.usesLeft); h = mix(h, c.flags); h = mix(h, c.buriedPain); h = mix(h, c.powerPctMod); h = mix(h, c.bonusDmg);
    sum = (sum + h) | 0; xor ^= h;
  }
  b = mix(b, sum); b = mix(b, xor); b = mix(b, g.delayed.length);
  for (const d of g.delayed) b = mix(b, d.effectId * 131 + d.targetUnit * 7 + d.value);
  if (g.pending) for (const o of g.pending.options) a = mix(a, o);
  return `${a >>> 0}:${b >>> 0}:${g.turn}:${g.winner}`;
}

/** 探索用のクローン:見えている情報だけから作り直す(相手の手札・山札の順番・乱数を覗かない) */
function blind(g: GameState, seed: number): GameState {
  return determinize(g, g.active as Side, seed);
}

export function chooseTurnBeam(root: GameState, opts: BeamOpts = {}): BeamResult {
  const me = root.active as Side;
  const width = opts.width ?? 16;
  const maxDepth = opts.maxDepth ?? 15;
  const w = opts.weights ?? DEFAULT_WEIGHTS;
  const start = opts.skipDeterminize ? root : blind(root, opts.seed ?? (root.turn * 7919 + root.seq));
  let nodes = 0;
  let best: Node = { g: start, actions: [], score: -Infinity };
  let frontier: Node[] = [{ g: start, actions: [], score: evaluate(start, me, w) }];
  const endEval = (n: Node, a: Action) => {
    const g2 = cloneGame(n.g);
    step(g2, a);
    nodes++;
    const sc = evaluate(g2, me, w);
    if (sc > best.score) best = { g: g2, actions: [...n.actions, a], score: sc };
  };
  for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
    const next = new Map<string, Node>();
    for (const n of frontier) {
      for (const a of legalActions(n.g)) {
        if (aKind(a) === AK.EndTurn) { endEval(n, a); continue; }
        const g2 = cloneGame(n.g);
        step(g2, a);
        nodes++;
        const acts = [...n.actions, a];
        if (g2.winner === me) return { actions: acts, score: evaluate(g2, me, w), nodes, state: g2 };
        if (g2.active !== me) { // ターンが替わった(通常は起きない)
          const sc = evaluate(g2, me, w);
          if (sc > best.score) best = { g: g2, actions: acts, score: sc };
          continue;
        }
        const k = stateKey(g2);
        const sc = evaluate(g2, me, w);
        const old = next.get(k);
        if (!old || old.score < sc) next.set(k, { g: g2, actions: acts, score: sc });
      }
    }
    frontier = [...next.values()].sort((x, y) => y.score - x.score).slice(0, width);
  }
  // 深さの上限に届いたものはそのまま終了させて採点
  for (const n of frontier) {
    const e = legalActions(n.g).find((a) => aKind(a) === AK.EndTurn);
    if (e !== undefined) endEval(n, e);
  }
  if (!best.actions.length) best.actions = [legalActions(root).find((a) => aKind(a) === AK.EndTurn)!];
  return { actions: best.actions, score: best.score, nodes, state: best.g };
}

/** 今打つ1手(先頭)。乱数・ドローで盤面が変わるので毎手探し直す */
export function beamMove(g: GameState, opts: BeamOpts = {}): Action {
  if (g.phase === 1) {
    // マリガン:行動力消費4以上のカードを戻す(仮の決め方)
    let m = 0;
    g.players[g.active].hand.slice(0, 5).forEach((c, i) => { const d = CARDS[c.defId]; if (typeof d.cost === "number" && d.cost >= 4) m |= 1 << i; });
    return pack(AK.Mulligan, m);
  }
  if (g.pending) {
    // 選択:それぞれ選んだ後を評価して一番良いもの
    const me = g.active as Side;
    let bestA = legalActions(g)[0], bestS = -Infinity;
    for (const a of legalActions(g)) {
      const g2 = cloneGame(g); step(g2, a);
      const sc = evaluate(g2, me, opts.weights ?? DEFAULT_WEIGHTS);
      if (sc > bestS) { bestS = sc; bestA = a; }
    }
    return bestA;
  }
  return chooseTurnBeam(g, opts).actions[0];
}

void CARDS;
