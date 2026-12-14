// 解放ターンのリーサル探索(2026-12-14 23:4x C。開発者の「先攻4・後攻3ターン目の一斉解放で仕留める」と Neon の [Q4]「解放ターンは専用の探索で厳密に」)。
// 1手 200ms の PUCT は、解放・装備・0コストが 6〜10 手続くターンの「全員倒せる手順」を取りこぼす。
// ・狂気100の味方がいる(か、敵の残りが少ない)自分のターンだけ動く
// ・決定化した世界で「敵の残り(ライフ+シールド+バリア+生きている数)」を減らす順にビームで探し、敵を全員倒せる手順を見つける
// ・見つけた手順を別の世界(乱数・山札の順が違う)でも打ち直し、決めた割合以上で勝てる時だけ採る。採れなければ null(PUCT に任せる)
// キャラ名・編成名は書かない(どの編成でも同じ)
import { cloneGame, legalActions, step, aKind, AK, gu, gs, livingOf, enemySide, U, S, type GameState, type Action, type Side } from "../engine/index.ts";
import { determinize } from "./belief.ts";
import { stateKey } from "./beam.ts";
import type { DeterminizeOpts } from "./belief.ts";

export interface LethalOpts {
  /** 確かめる世界の数(既定 6) */
  worlds?: number;
  /** 何割の世界で勝てれば採るか(既定 0.8) */
  need?: number;
  width?: number; // 既定 24
  maxDepth?: number; // 既定 14
  timeMs?: number; // 既定 80
  seed?: number;
  determinize?: DeterminizeOpts;
}

/** 敵の残り(小さいほど良い):ライフ+シールド、バリア1点=15、生きている1体=40 */
function remain(g: GameState, me: Side): number {
  let r = 0;
  for (const u of livingOf(g, enemySide(me))) r += gu(g, u, U.Hp) + gu(g, u, U.Shield) + 15 * gs(g, u, S.Barrier) + 40;
  return r;
}

/** 動かすか:自分のターンで、狂気100の味方がいるか、敵の残りが少ない */
export function lethalWorthTrying(g: GameState): boolean {
  if (g.phase !== 0 || g.winner !== -1) return false;
  const me = g.active as Side;
  for (const u of livingOf(g, me)) if (gu(g, u, U.Madness) >= 100) return true;
  let hp = 0;
  for (const u of livingOf(g, enemySide(me))) hp += gu(g, u, U.Hp) + gu(g, u, U.Shield);
  return hp <= 120;
}

interface N { g: GameState; acts: Action[]; sc: number }

function beamLethal(start: GameState, me: Side, width: number, maxDepth: number, deadline: number): Action[] | null {
  let frontier: N[] = [{ g: start, acts: [], sc: remain(start, me) }];
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = new Map<string, N>();
    for (const n of frontier) {
      if (performance.now() > deadline) return null;
      for (const a of legalActions(n.g)) {
        if (aKind(a) === AK.EndTurn) continue;
        const g2 = cloneGame(n.g);
        step(g2, a);
        const acts = [...n.acts, a];
        if (g2.winner === me) return acts;
        if (g2.winner !== -1 || g2.active !== me) continue;
        const k = stateKey(g2);
        const sc = remain(g2, me);
        const old = next.get(k);
        if (!old || sc < old.sc) next.set(k, { g: g2, acts, sc });
      }
    }
    frontier = [...next.values()].sort((x, y) => x.sc - y.sc).slice(0, width);
  }
  return null;
}

/** 手順を別の世界で打ち直して勝てるか */
function replayWins(w: GameState, me: Side, acts: Action[]): boolean {
  const g = cloneGame(w);
  for (const a of acts) {
    if (g.winner !== -1 || g.active !== me) return false;
    if (!legalActions(g).includes(a)) return false;
    step(g, a);
  }
  return g.winner === me;
}

/** 今のターンで敵を全員倒せる手順(見つからない・確かでなければ null) */
export function findLethal(truth: GameState, opts: LethalOpts = {}): Action[] | null {
  if (!lethalWorthTrying(truth)) return null;
  const me = truth.active as Side;
  const W = opts.worlds ?? 6, need = opts.need ?? 0.8;
  const deadline = performance.now() + (opts.timeMs ?? 80);
  const seed0 = (opts.seed ?? truth.turn * 7919 + truth.seq * 31 + 5) >>> 0;
  const worlds: GameState[] = [];
  for (let i = 0; i < W; i++) worlds.push(determinize(truth, me, seed0 + i * 9973, opts.determinize));
  const tried = new Set<string>();
  // 2つの世界まで手順の元にする(乱数で倒せる手順が変わる事がある)
  for (let src = 0; src < Math.min(2, W); src++) {
    const acts = beamLethal(worlds[src], me, opts.width ?? 24, opts.maxDepth ?? 14, deadline);
    if (!acts) continue;
    const key = acts.join(",");
    if (tried.has(key)) continue;
    tried.add(key);
    let ok = 0;
    for (let i = 0; i < W; i++) if (i === src || replayWins(worlds[i], me, acts)) ok++;
    if (ok >= need * W) return acts;
    if (performance.now() > deadline) break;
  }
  return null;
}
