// 毒デッキ上級者の「鉄板」がどれだけ出ているか(開発者 04:41):環行・ラモンナの狂気解放の回数と、毒の蔓延・聖なる骨肉を拾えた回数
// npx tsx scripts/poison-stats.ts <試合数> [mirror|random] [poison|beam]
//   最後の引数:毒デッキ側を上級者 CPU(poison)で回すか、ただのビーム(beam)で回すか
import { newGame, step, aKind, aIndex, AK, CHAR_LIST, CARDS, histTurn, histUsed, histDef, type Team, type GameState, type Side } from "../src/engine/index.ts";
import { beamMove } from "../src/ai/beam.ts";
import { poisonPilotMove } from "../src/ai/pilots/poison.ts";
import { POISON_DECK, randomTeam } from "../src/verify/teams.ts";

const games = Number(process.argv[2] ?? 30);
const mode = process.argv[3] ?? "random";
const pilot = process.argv[4] ?? "poison";
const KEEP = new Set(["ニムフィーア/4", "サルバドル/2②"]);
function pick(g: GameState, side: Side): string[] {
  const h = g.players[side].skillHistory, out: string[] = [];
  for (let i = h.length - 1; i >= 0 && out.length < 2; i--) {
    if (histTurn(h[i]) >= g.turn || histUsed(h[i]) & 1) continue;
    out.push(CARDS[histDef(h[i])].key);
  }
  return out;
}
let bursts = 0, good = 0, win = 0;
for (let i = 0; i < games; i++) {
  const foe: Team = mode === "mirror" ? POISON_DECK : randomTeam(700 + i);
  const ps = (i % 2) as Side;
  const g = newGame((ps === 0 ? [POISON_DECK, foe] : [foe, POISON_DECK]) as [Team, Team], 424242 + i);
  let k = 0;
  while (g.winner === -1 && k < 4000) {
    const isP = g.active === ps;
    const a = isP ? (pilot === "poison" ? poisonPilotMove(g, { width: 16 }) : beamMove(g, { width: 16 })) : beamMove(g, { width: 16 });
    if (isP && aKind(a) === AK.Burst && CHAR_LIST[g.charIds[aIndex(a)]].key === "環行・ラモンナ") {
      bursts++;
      if (pick(g, ps).some((x) => KEEP.has(x))) good++;
    }
    step(g, a); k++;
  }
  if (g.winner === ps) win++;
}
console.log(`毒デッキ(${pilot}) vs ${mode}:勝ち ${win}/${games}  環行・ラモンナの狂気解放 ${bursts}回、うち毒の蔓延・聖なる骨肉を拾えた ${good}回`);
