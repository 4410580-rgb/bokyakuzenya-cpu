import { newGame, legalActions, step, cloneGame, alive, CARDS, CHAR_LIST, aKind, aIndex } from "../src/engine/index.ts";
import { checkInvariants } from "../src/verify/fuzzer.ts";
import { PROTO_TEAMS } from "../src/verify/teams.ts";
import { nextU32 } from "../src/engine/rng.ts";
// fuzz と同じ乱数の流れを再現するのは手間なので、別の seed で同じ不具合を探す
for (let seed = 1; seed < 3000; seed++) {
  let s = seed;
  const g = newGame([PROTO_TEAMS[0], PROTO_TEAMS[3]], seed);
  let n = 0, last = "";
  while (g.winner === -1 && n < 3000) {
    const acts = legalActions(g);
    s = nextU32(s);
    let a = acts[s % acts.length];
    if ((a & 0xf) === 2 && acts.length > 1 && (s >>> 8) % 4 !== 0) a = acts[(s >>> 12) % (acts.length - 1)];
    const p = g.players[g.active];
    last = aKind(a) === 0 ? CARDS[p.hand[aIndex(a)].defId].key : aKind(a) === 1 ? "burst:" + CHAR_LIST[g.charIds[aIndex(a)]].key : String(aKind(a));
    step(g, a); n++;
    const e = checkInvariants(g);
    if (e.length) { console.log(seed, n, last, e); process.exit(0); }
  }
}
