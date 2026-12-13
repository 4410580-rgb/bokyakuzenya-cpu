// CPU 同士の対戦:beam vs random(DoD:95%以上)、時間も計る
import { newGame, legalActions, step, aKind, AK, type GameState, type Action } from "../src/engine/index.ts";
import { beamMove } from "../src/ai/beam.ts";
import { PROTO_TEAMS, randomTeam } from "../src/verify/teams.ts";
import { nextU32 } from "../src/engine/rng.ts";

type Bot = (g: GameState, s: { r: number }) => Action;
const random: Bot = (g, s) => { const a = legalActions(g); s.r = nextU32(s.r); let x = a[s.r % a.length]; if (aKind(x) === AK.EndTurn && a.length > 1 && (s.r >>> 8) % 4) x = a[(s.r >>> 12) % (a.length - 1)]; return x; };
const width = Number(process.argv[3] ?? 16);
const beam: Bot = (g) => beamMove(g, { width });
const games = Number(process.argv[2] ?? 40);
let beamWins = 0, n = 0, ms = 0, moves = 0;
const t0 = performance.now();
for (let i = 0; i < games; i++) {
  const mirror = process.argv.includes("--mirror");
  const all = process.argv.includes("--all");
  const ta = all ? randomTeam(9000 + (i >> 1)) : PROTO_TEAMS[i % 4];
  const tb = mirror ? ta : all ? randomTeam(19000 + (i >> 1)) : PROTO_TEAMS[(i + 1 + (i >> 2)) % 4];
  const g = newGame([ta, tb], 1000 + i);
  const beamSide = i % 2;
  const s = { r: 77 + i };
  let k = 0;
  while (g.winner === -1 && k < 3000) {
    const t = performance.now();
    const a = g.active === beamSide ? beam(g, s) : random(g, s);
    if (g.active === beamSide) { ms += performance.now() - t; moves++; }
    step(g, a); k++;
  }
  n++;
  if (g.winner === beamSide) beamWins++;
}
console.log(`beam(width=${width}) vs random: ${beamWins}/${n} = ${(100 * beamWins / n).toFixed(1)}%  平均 ${(ms / moves).toFixed(1)}ms/手  全体 ${((performance.now() - t0) / 1000).toFixed(1)}s`);
