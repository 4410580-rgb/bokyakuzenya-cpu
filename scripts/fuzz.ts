import { fuzz } from "../src/verify/fuzzer.ts";
import { PROTO_TEAMS } from "../src/verify/teams.ts";
const games = Number(process.argv[2] ?? 1000);
const clone = process.argv.includes("--clone");
let total = 0, errs = 0, steps = 0, ms = 0;
for (let i = 0; i < PROTO_TEAMS.length; i++) for (let j = 0; j < PROTO_TEAMS.length; j++) {
  if (i === j) continue;
  const r = fuzz([PROTO_TEAMS[i], PROTO_TEAMS[j]], Math.ceil(games / 12), 1000 * i + j + 1, { clone });
  total += r.games; steps += r.steps; ms += r.ms; errs += r.errors.length;
  for (const e of r.errors.slice(0, 2)) console.log(`team${i} vs team${j} seed=${e.seed} turn=${e.turn}\n  ` + e.msg.join("\n  "));
  console.log(`team${i} vs team${j}: wins=${r.wins.join("/")} errors=${r.errors.length}`);
}
console.log(`games=${total} steps=${steps} errors=${errs} ${(steps / (ms / 1000)).toFixed(0)} steps/s ${(ms).toFixed(0)}ms`);
