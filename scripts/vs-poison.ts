// 基準:毒デッキの上級者 CPU を相手に、こちらの CPU が何割勝てるか(目標 3割)
import { newGame, step, type Team } from "../src/engine/index.ts";
import { beamMove } from "../src/ai/beam.ts";
import { poisonPilotMove } from "../src/ai/pilots/poison.ts";
import { POISON_DECK, randomTeam, PROTO_TEAMS } from "../src/verify/teams.ts";

const games = Number(process.argv[2] ?? 40);
const mode = process.argv[3] ?? "mirror"; // mirror | random | proto
const width = Number(process.argv[4] ?? 16);
let win = 0, n = 0, turns = 0;
const t0 = performance.now();
for (let i = 0; i < games; i++) {
  const mine: Team = mode === "mirror" ? POISON_DECK : mode === "proto" ? PROTO_TEAMS[i % 4] : randomTeam(500 + i);
  const cpuSide = i % 2; // 先後を入れ替える
  const teams = (cpuSide === 0 ? [mine, POISON_DECK] : [POISON_DECK, mine]) as [Team, Team];
  const g = newGame(teams, 31337 + i);
  let k = 0;
  while (g.winner === -1 && k < 4000) {
    step(g, g.active === cpuSide ? beamMove(g, { width }) : poisonPilotMove(g, { width }));
    k++;
  }
  n++; turns += g.turn;
  if (g.winner === cpuSide) win++;
}
console.log(`CPU(beam ${width}, deck=${mode}) vs 毒デッキの上級者: ${win}/${n} = ${(100 * win / n).toFixed(1)}%  平均 ${(turns / n).toFixed(1)}ターン  ${((performance.now() - t0) / 1000).toFixed(0)}s`);
