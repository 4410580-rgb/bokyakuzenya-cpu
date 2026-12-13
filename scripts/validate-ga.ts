// GA の上位の編成を、新しいシードの多めの試合で毒デッキ上級者と対戦させて確かめる
import { readFileSync } from "node:fs";
import { newGame, step, type Team } from "../src/engine/index.ts";
import { beamMove } from "../src/ai/beam.ts";
import { poisonPilotMove } from "../src/ai/pilots/poison.ts";
import { POISON_DECK } from "../src/verify/teams.ts";
const games = Number(process.argv[2] ?? 60), top = Number(process.argv[3] ?? 3);
const st = JSON.parse(readFileSync("data/ga-poison.json", "utf8"));
for (const ind of st.pop.slice(0, top) as { team: Team }[]) {
  let w = 0;
  for (let i = 0; i < games; i++) {
    const side = i % 2;
    const g = newGame((side === 0 ? [ind.team, POISON_DECK] : [POISON_DECK, ind.team]) as [Team, Team], 777000 + i);
    let k = 0;
    while (g.winner === -1 && k < 4000) { step(g, g.active === side ? beamMove(g, { width: 16 }) : poisonPilotMove(g, { width: 16 })); k++; }
    if (g.winner === side) w++;
  }
  console.log(`${(100 * w / games).toFixed(0)}% (${w}/${games}) ${ind.team.chars.join("・")} | ${ind.team.keyOrders.join("・")} | ${ind.team.fates.join("・")}`);
}
