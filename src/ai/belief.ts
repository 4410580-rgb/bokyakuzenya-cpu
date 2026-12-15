// 見えている情報だけから、矛盾のない「世界」を1つ作る(Neon E0 4往復目 [Q1])。
// 探索(ビーム・PUCT)は必ずこれを通すので、相手の手札や山札の順番・乱数を覗けない
import { cloneGame, CARDS, CARD_BY_KEY, CHAR_LIST, keyOrderIds, fateIds, enemySide, unitsOf, CardFlag, makeCard, type GameState, type Side, type CardInst } from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";
import { META_DECKS, POISON_DECK } from "../verify/teams.ts";
import { FATE_TIER, KEY_ORDER_TIER, TIER_WEIGHT, UNKNOWN_TIER_WEIGHT } from "./tiers.ts";

// 見せていないキーオーダー・運命の札は、対人戦のティアで重み付けして選ぶ(Carbon B0:全種一様だと強い札の脅威が薄まる)
let tierW: Float64Array | null = null;
function tierWeight(id: number): number {
  if (!tierW) {
    tierW = new Float64Array(CARDS.length);
    for (let i = 1; i < CARDS.length; i++) {
      const d = CARDS[i];
      const t = d.kind === "keyOrder" ? KEY_ORDER_TIER[d.key] : d.kind === "fate" ? FATE_TIER[d.key] : undefined;
      tierW[i] = t ? TIER_WEIGHT[t] : UNKNOWN_TIER_WEIGHT;
    }
  }
  return tierW[id];
}
/** list から重みに比例して1つ選んで取り除く */
function pickWeighted(list: number[], s: { v: number }): number {
  let tot = 0;
  for (const id of list) tot += tierWeight(id);
  s.v = nextU32(s.v);
  let x = (s.v / 4294967296) * tot;
  for (let i = 0; i < list.length; i++) {
    x -= tierWeight(list[i]);
    if (x < 0) return list.splice(i, 1)[0];
  }
  return list.pop()!;
}

export interface DeterminizeOpts {
  /** 相手のキーオーダー・運命の札が対戦前に分かっているか(既定 false:実戦と同じく分からない) */
  openDeck?: boolean;
  /**
   * 編成読み(2026-12-14 23:2x C。開発者の「アイギス+サルバドルなら死の分析・回帰はほぼ入っている」の読み):
   * 相手のキャラが環境デッキ(META_DECKS・POISON_DECK)と 3体以上一致する時、見えていない札をその編成の札から埋める確率(0〜1。既定 0=使わない)。
   * 4体一致はそのまま、3体一致は半分。使われた札がその編成に無ければ、その編成の重みを下げる
   */
  archetype?: number;
}

interface Arch { chars: Set<string>; ko: number[]; fate: number[] }
let ARCHS: Arch[] | null = null;
function archetypes(): Arch[] {
  if (!ARCHS) {
    const ids = (keys: string[]) => keys.map((k) => CARD_BY_KEY.get(k)?.id).filter((x): x is number => x !== undefined);
    ARCHS = [POISON_DECK, ...Object.values(META_DECKS)].map((t) => ({ chars: new Set(t.chars), ko: ids(t.keyOrders), fate: ids(t.fates) }));
  }
  return ARCHS;
}
/** 相手の編成に合う環境デッキを1つ選ぶ(合わない・混ぜない時は null) */
function pickArchetype(g: GameState, opp: Side, seen: Set<number>, strength: number, s: { v: number }): Arch | null {
  const chars = new Set<string>();
  for (const u of unitsOf(opp)) chars.add(CHAR_LIST[g.charIds[u]]?.key);
  const cands: [Arch, number][] = [];
  let best = 0;
  for (const a of archetypes()) {
    let m = 0;
    for (const c of a.chars) if (chars.has(c)) m++;
    if (m < 3) continue;
    let w = m === 4 ? 1 : 0.5;
    for (const id of seen) {
      const d = CARDS[id];
      if (!d || d.derived || (d.kind !== "keyOrder" && d.kind !== "fate")) continue;
      w *= (d.kind === "keyOrder" ? a.ko : a.fate).includes(id) ? 2 : 0.25;
    }
    cands.push([a, w]);
    best = Math.max(best, m);
  }
  if (!cands.length) return null;
  const tot = cands.reduce((x, [, w]) => x + w, 0);
  // 混ぜる確率:強さ × 一致の度合い × 使われた札との合い方(合わない札が出ていれば下がる)
  const q = strength * (best === 4 ? 1 : 0.5) * Math.min(1, tot);
  s.v = nextU32(s.v);
  if (s.v / 4294967296 >= q) return null;
  s.v = nextU32(s.v);
  let x = (s.v / 4294967296) * tot;
  for (const [a, w] of cands) { x -= w; if (x < 0) return a; }
  return cands[cands.length - 1][0];
}

function shuffle<T>(a: T[], s: { v: number }) {
  for (let i = a.length - 1; i > 0; i--) {
    s.v = nextU32(s.v);
    const j = s.v % (i + 1);
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
}

/**
 * viewer から見た決定化:
 * ・自分:手札はそのまま、山札は順番だけシャッフルする
 * ・相手:見えているカード(KnownToEnemy)は手札に固定。残りの手札と山札を合わせてシャッフルし、同じ枚数ずつ配り直す。
 *   openDeck でない時は、まだ見せていないキーオーダー・運命の札を「見せていない物」から対人戦のティアの重みで入れ替える
 * ・乱数のシードも替える
 */
export function determinize(truth: GameState, viewer: Side, seed: number, opts: DeterminizeOpts = {}): GameState {
  const g = cloneGame(truth);
  const s = { v: seed >>> 0 || 1 };
  shuffle(g.players[viewer].deck, s);
  const opp = g.players[enemySide(viewer)];
  const pinned: CardInst[] = [];
  const pool: CardInst[] = [];
  for (const c of opp.hand) (c.flags & CardFlag.KnownToEnemy ? pinned : pool).push(c);
  const handSize = opp.hand.length;
  pool.push(...opp.deck);
  if (!opts.openDeck) {
    const seen = new Set(opp.revealed);
    for (const c of pinned) seen.add(c.origDefId);
    const freeKO = keyOrderIds().filter((id) => !CARDS[id].derived && !seen.has(id));
    const freeFate = fateIds().filter((id) => !CARDS[id].derived && !seen.has(id)); // 魂の誕生(打てない・持っていると変わる)もデッキに入る札なので候補に入れる
    const arch = opts.archetype ? pickArchetype(g, enemySide(viewer), seen, opts.archetype, s) : null;
    const archKO = arch ? arch.ko.filter((id) => !seen.has(id)) : [];
    const archFate = arch ? arch.fate.filter((id) => !seen.has(id)) : [];
    // 見せていない札を差し替える。手札・山札だけでなく、使わずに捨てて次の山札に戻る札(returnPool)も同じ(正体が漏れていた。Carbon E1 2026-12-15)
    const swap = new Map<number, number>(); // 本当の札 → 仮の札(デッキに登録した札の一覧も揃える)
    const back = opp.returnPool.slice();
    for (const list0 of [pool, back]) for (let i = 0; i < list0.length; i++) {
      const c = list0[i], d = CARDS[c.origDefId];
      if (d.derived || (d.kind !== "keyOrder" && d.kind !== "fate")) continue;
      if (seen.has(c.origDefId)) continue;
      const list = d.kind === "keyOrder" ? freeKO : freeFate;
      const al = d.kind === "keyOrder" ? archKO : archFate;
      let id = -1;
      if (al.length) {
        s.v = nextU32(s.v);
        id = al.splice(s.v % al.length, 1)[0];
        const k = list.indexOf(id);
        if (k >= 0) list.splice(k, 1);
      } else if (list.length) id = pickWeighted(list, s);
      if (id < 0) continue;
      const n = makeCard(g, id, -1);
      if (c.flags & CardFlag.Registered) { n.flags |= CardFlag.Registered; swap.set(c.origDefId, id); }
      list0[i] = n;
    }
    opp.returnPool = back;
    opp.registered = opp.registered.map((id) => swap.get(id) ?? id);
  }
  shuffle(pool, s);
  opp.hand = pinned.concat(pool.slice(0, handSize - pinned.length));
  opp.deck = pool.slice(handSize - pinned.length);
  s.v = nextU32(s.v);
  g.rng = s.v || 1;
  return g;
}
