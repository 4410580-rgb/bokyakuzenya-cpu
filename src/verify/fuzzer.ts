// 不変条件の Fuzzer:ランダムな合法手で大量に対戦させ、壊れた状態がないか調べる(src/ai は import しない)
import {
  newGame, legalActions, step, cloneGame, gu, gs, alive, handLimit, U, S, CARDS, type GameState, type Team,
} from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";

export function checkInvariants(g: GameState): string[] {
  const e: string[] = [];
  for (let u = 0; u < 8; u++) {
    const hp = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp), sh = gu(g, u, U.Shield), md = gu(g, u, U.Madness);
    if (alive(g, u)) {
      if (hp < 1 || hp > mx) e.push(`u${u} hp=${hp}/${mx}`);
    } else if (hp !== 0) e.push(`u${u} 死亡なのに hp=${hp}`);
    if (sh < 0) e.push(`u${u} shield=${sh}`);
    if (md < 0 || md > 100) e.push(`u${u} 狂気=${md}`);
    if (gs(g, u, S.Barrier) > 3) e.push(`u${u} バリア=${gs(g, u, S.Barrier)}`);
    if (gs(g, u, S.Charge) > 5) e.push(`u${u} 蓄力=${gs(g, u, S.Charge)}`);
    if (gs(g, u, S.Slow) > 3) e.push(`u${u} 鈍化=${gs(g, u, S.Slow)}`);
    for (let s = 0; s < S.NUM; s++) if (gs(g, u, s) < 0) e.push(`u${u} 状態${s}=${gs(g, u, s)}`);
    if (!alive(g, u)) {
      if (sh !== 0 || gu(g, u, U.FateDefId) !== 0) e.push(`u${u} 死亡なのにシールド・札が残る`); // 狂気は残る(復活で死ぬ前のまま。実機 2026-12-14)
      void md;
      for (let s = 0; s < S.NUM; s++) if (s !== S.DeathMatch && gs(g, u, s) !== 0) e.push(`u${u} 死亡なのに状態${s}=${gs(g, u, s)}`);
    }
  }
  for (const side of [0, 1] as const) {
    const p = g.players[side];
    if (p.ap < 0) e.push(`p${side} 行動力=${p.ap}`);
    if (p.apMax < 0 || p.apMax > 10) e.push(`p${side} 上限=${p.apMax}`);
    if (p.hand.length > Math.max(handLimit(g, side), 14)) e.push(`p${side} 手札=${p.hand.length}/${handLimit(g, side)}`);
    for (const c of [...p.hand, ...p.deck]) {
      if (!CARDS[c.defId]) e.push(`p${side} 不明なカード ${c.defId}`);
      if (c.owner >= 0 && !alive(g, c.owner) && p.hand.includes(c)) e.push(`p${side} 死亡キャラのカードが手札に`);
      if (c.owner >= 0 && (c.owner >> 2) !== side) e.push(`p${side} 相手のキャラのカード`);
    }
  }
  return e;
}

export interface FuzzResult {
  games: number;
  steps: number;
  wins: [number, number, number];
  errors: { seed: number; turn: number; msg: string[] }[];
  ms: number;
}

export function fuzz(teams: [Team, Team], games: number, seed0 = 1, opts: { clone?: boolean } = {}): FuzzResult {
  const r: FuzzResult = { games, steps: 0, wins: [0, 0, 0], errors: [], ms: 0 };
  const t0 = performance.now();
  let s = seed0;
  for (let i = 0; i < games; i++) {
    s = nextU32(s);
    const seed = s;
    let g = newGame(teams, seed);
    let n = 0;
    try {
      while (g.winner === -1 && n < 5000) {
        const acts = legalActions(g);
        if (acts.length === 0) throw new Error("合法手がない");
        // ターン終了に偏りすぎないよう、終了は 1/4 の確率でだけ選ぶ
        s = nextU32(s);
        let a = acts[s % acts.length];
        if ((a & 0xf) === 2 && acts.length > 1 && (s >>> 8) % 4 !== 0) a = acts[(s >>> 12) % (acts.length - 1)];
        if (opts.clone) g = cloneGame(g);
        step(g, a);
        n++;
        const e = checkInvariants(g);
        if (e.length) { r.errors.push({ seed, turn: g.turn, msg: e }); break; }
      }
      if (g.winner === -1) r.errors.push({ seed, turn: g.turn, msg: ["5000手で終わらない"] });
      else r.wins[g.winner]++;
    } catch (err) {
      r.errors.push({ seed, turn: g.turn, msg: [String((err as Error).stack ?? err)] });
    }
    r.steps += n;
  }
  r.ms = performance.now() - t0;
  return r;
}
