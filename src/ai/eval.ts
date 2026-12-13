// 手組みの評価関数(Neon E0 3往復目 [Q3] の初期の重み)。重みは学習で差し替えられるよう外に出す
import { gu, gs, alive, unitsOf, enemySide, CHAR_LIST, U, S, DelayedKind, type GameState, type Side } from "../engine/index.ts";

export interface EvalWeights {
  alive: number;
  hp: number;
  hpRatio: number;
  shield: number;
  barrier: number;
  madnessFull: number;
  madnessPer: number;
  fate: number;
  st: Partial<Record<number, number>>; // 状態1点あたり
  apMax: number;
  hand: number;
  handCap: number;
  delayedHeal: number;
  delayedMadness: number;
  burstThreat: number;
  win: number;
}

export const DEFAULT_WEIGHTS: EvalWeights = {
  alive: 120,
  hp: 1.0,
  hpRatio: 40,
  shield: 0.7,
  barrier: 18,
  madnessFull: 45,
  madnessPer: 0.3,
  fate: 22,
  st: {
    [S.SpecialEff]: 18, [S.Strength]: 12, [S.Growth]: 1.2, [S.Charge]: 10, [S.Sturdy]: 12, [S.Taunt]: 6, [S.Counter]: 1.5,
    [S.Empower]: 8, [S.TempSpecialEff]: 6,
    [S.Coma]: -25, [S.BlissfulSleep]: -15, [S.Grief]: -12, [S.Vulnerable]: -10, [S.Void]: -10, [S.Entangle]: -10,
    [S.WeakPoint]: -10, [S.Slow]: -8, [S.Paralyze]: -8, [S.SpecialEffDown]: -15, [S.ApBorrow]: -10, [S.Poison]: -2.5,
    [S.Bleed]: -1.0, [S.SinMark]: -3.0, [S.Weaken]: -6, [S.MadnessSeal]: -0.5,
  },
  apMax: 25,
  hand: 2,
  handCap: 8,
  delayedHeal: 0.5,
  delayedMadness: 0.2,
  burstThreat: 20,
  win: 100000,
};

const ST_KEYS = (w: EvalWeights) => Object.keys(w.st).map(Number);

function sideScore(g: GameState, side: Side, w: EvalWeights, keys: number[]): number {
  let v = 0;
  for (const u of unitsOf(side)) {
    if (!alive(g, u)) continue;
    const hp = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp);
    v += w.alive + w.hp * hp + (w.hpRatio * hp) / mx + w.shield * gu(g, u, U.Shield);
    v += w.barrier * gs(g, u, S.Barrier);
    const md = gu(g, u, U.Madness);
    v += md >= 100 ? w.madnessFull : md * w.madnessPer;
    if (gu(g, u, U.FateDefId)) v += w.fate;
    for (const k of keys) { const n = gs(g, u, k); if (n) v += n * w.st[k]!; }
  }
  const p = g.players[side];
  v += w.apMax * p.apMax + w.hand * Math.min(p.hand.length, w.handCap);
  for (const d of g.delayed) {
    if (d.side !== side) continue;
    if (d.kind === DelayedKind.Heal) v += w.delayedHeal * d.value;
    else if (d.kind === DelayedKind.Madness) v += w.delayedMadness * d.value;
  }
  return v;
}

export function evaluate(g: GameState, side: Side, w: EvalWeights = DEFAULT_WEIGHTS): number {
  if (g.winner === side) return w.win - g.turn;
  if (g.winner === enemySide(side)) return -w.win + g.turn;
  if (g.winner === 2) return 0;
  const keys = ST_KEYS(w);
  let v = sideScore(g, side, w, keys) - sideScore(g, enemySide(side), w, keys);
  // 相手の狂気解放の脅威
  for (const u of unitsOf(enemySide(side))) {
    if (alive(g, u) && gu(g, u, U.Madness) >= 100 && gs(g, u, S.Coma) === 0) v -= w.burstThreat;
  }
  void CHAR_LIST;
  return v;
}
