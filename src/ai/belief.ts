// 見えている情報だけから、矛盾のない「世界」を1つ作る(Neon E0 4往復目 [Q1])。
// 探索(ビーム・PUCT)は必ずこれを通すので、相手の手札や山札の順番・乱数を覗けない
import { cloneGame, CARDS, keyOrderIds, fateIds, enemySide, CardFlag, makeCard, type GameState, type Side, type CardInst } from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";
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
    for (let i = 0; i < pool.length; i++) {
      const d = CARDS[pool[i].origDefId];
      if (d.derived || (d.kind !== "keyOrder" && d.kind !== "fate")) continue;
      if (seen.has(pool[i].origDefId)) continue;
      const list = d.kind === "keyOrder" ? freeKO : freeFate;
      if (!list.length) continue;
      pool[i] = makeCard(g, pickWeighted(list, s), -1);
    }
  }
  shuffle(pool, s);
  opp.hand = pinned.concat(pool.slice(0, handSize - pinned.length));
  opp.deck = pool.slice(handSize - pinned.length);
  s.v = nextU32(s.v);
  g.rng = s.v || 1;
  return g;
}
