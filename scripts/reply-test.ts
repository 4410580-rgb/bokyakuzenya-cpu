// 4ターン目(通算7)の3つの打ち方に、A さんが実際に次のターンで打った手をそのまま返させる(開発者 2026-12-16 18:33「A さんの動きはあまり変化しないっていう前提だよね」)
// A さんの通算8の手札・山札は記録のとおり(ログ番号 0066)。昏睡の相手だけ、実際のニムフィーアと、狂気100の環行の2通り。その後は CPU どうし
// npx tsx scripts/reply-test.ts --out <jsonl> --start N --max n --ms 100 / まとめ:npx tsx scripts/reply-test.ts judge <jsonl>
import { appendFileSync, readFileSync } from "node:fs";
import { step, cloneGame, makeCard, cardId, CARDS, CardFlag, gu, gs, U, S, type GameState } from "../src/engine/index.ts";
import { scene7 } from "./scenes-20261216.ts";
import { runLine } from "./human-opt.ts";
import { determinize } from "../src/ai/belief.ts";
import { createCpu } from "../src/ai/cpu.ts";
const opt = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
type Tok = [string, number, number];
const A = "攻撃", A0 = "アイギス/0", A1 = "アイギス/1", A3 = "アイギス/3", N4 = "ニムフィーア/4", K2 = "環行・ラモンナ/2②", D2 = "ドゥルセイン/3②", SI = "死の分析", SU = "吸う", KK = "解放";
const MINE: [string, Tok[]][] = [
  ["開発者の手", [[SI, -1, 0], [A1, 0, -1], [KK, 2, -1], [SU, -1, 2], [A, 0, -1], [A3, 2, 4], [K2, 2, 4]]],
  ["毒の蔓延・解放は残す", [[SI, -1, 0], [A1, 0, -1], [N4, 1, -1], [A, 0, -1]]],
  ["毒の蔓延・解放もする", [[SI, -1, 0], [A1, 0, -1], [KK, 2, -1], [N4, 1, -1], [A, 0, -1], [A3, 2, 4], [D2, 2, -1]]],
];
const reply = (coma: number): Tok[] => [["キャティグラ/X", 7, -1], [KK, 4, coma], [KK, 7, -1], [A0, 4, -1], [A, 5, -1], [A, 4, -1], ["キャティグラ/2①", 7, -1]];
const REPLY: [string, Tok[] | null][] = [["A さんの実際の手(昏睡はニムフィーア)", reply(1)], ["同じ手で昏睡だけ環行", reply(2)], ["CPU が選ぶ(札は同じ)", null]];
const HAND: [string, number][] = [[A, 5], [A, 4], ["キャティグラ/2①", 7], ["キャティグラ/X", 7], ["キャティグラ/2②", 7], ["ドゥルセイン/1", 6], [D2, 6], [A0, 4], [A3, 4]], NEXT: [string, number][] = [["回帰の扉を越え", -1]], REST: [string, number][] = [[A, 5], ["隠世の輪廻", -1]];
function setA(g: GameState) { const mk = ([k, o]: [string, number]) => { const c = makeCard(g, cardId(k), o); if (o < 0) c.flags |= CardFlag.Registered; return c; }; const p = g.players[1], h = HAND.map(mk), n = NEXT.map(mk), r = REST.map(mk); p.hand = h; p.deck = DRAW_FROM_END ? [...r, ...n] : [...n, ...r]; }
export { setA, MINE };
const DRAW_FROM_END = readFileSync(new URL("../src/engine/core.ts", import.meta.url), "utf8").includes("deck.pop(");
const st = (g: GameState) => Array.from({ length: 8 }, (_, u) => gu(g, u, U.Alive) ? `${gu(g, u, U.Hp)}/${gu(g, u, U.Madness)}b${gs(g, u, S.Barrier)}p${gs(g, u, S.Poison)}${gs(g, u, S.Coma) ? "昏" : ""}` : "†").join(" ");
if (!/reply-test/.test(process.argv[1])) { /* 部品だけ使う */ } else if (process.argv[2] === "judge") {
  const R = readFileSync(process.argv[3], "utf8").split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { r: number[] }).r), n = R.length, z = Number(opt("--z", "2.39"));
  console.log(`${n}組`);
  (R[0].length === 3 ? [REPLY[2]] : REPLY).forEach(([rn], j) => { const k0 = j * 3; console.log(`## ${rn}`); MINE.forEach(([mn], m) => { const k = k0 + m, a = R.reduce((s, r) => s + r[k], 0) / n, d = R.reduce((s, r) => s + r[k] - r[k0], 0) / n, v = Math.sqrt(R.reduce((s, r) => s + (r[k] - r[k0] - d) ** 2, 0) / n); console.log(`${mn} ${(100 * a).toFixed(1)}% 差 ${(100 * d).toFixed(1)} ±${(100 * z * v / Math.sqrt(n)).toFixed(1)}`); }); });
} else {
  const s0 = Number(opt("--start", "0")), n = Number(opt("--max", "10")), ms = Number(opt("--ms", "100")), oms = Number(opt("--oms", String(ms))), only = opt("--only", ""); // oms=相手だけの思考時間・only=返し方の番号
  for (let p = s0; p < s0 + n; p++) { const w = determinize(scene7(), 0, 1000003 * (p + 1) + 17), r: number[] = [];
    for (const [rn, line] of only ? [REPLY[Number(only)]] : REPLY) for (const [mn, mine] of MINE) { const g = cloneGame(w), bots = [createCpu({ timeMs: ms }), createCpu({ timeMs: oms })]; runLine(g, mine, bots[0]);
      if (g.winner === -1) { setA(g); if (p === s0 && process.argv.includes("--show")) console.log(mn, "|", rn, "\n  前", st(g)); if (line) { runLine(g, line, bots[1]); if (p === s0 && process.argv.includes("--show")) console.log("  後", st(g), "Aさん残り手札", g.players[1].hand.map((c) => CARDS[c.defId].name).join("・")); } }
      for (let k = 0; g.winner === -1 && k < 3000; k++) step(g, bots[g.active](g)); r.push(g.winner === 0 ? 1 : g.winner === 1 ? 0 : 0.5); }
    appendFileSync(opt("--out", "/tmp/reply.jsonl"), JSON.stringify({ p, r }) + "\n"); console.log(p, r.join(" ")); }
}
