// 手が割れた場面で、2つの打ち方のそれぞれから続きを標準の CPU どうしで最後まで戦わせ、どちらが得かを測る(Carbon E1 2026-12-15 21:0x)
// 1組 = 同じ世界(相手の見えていない札・山札の順番・乱数)で A と B を1回ずつ。npx tsx scripts/branch-test.ts <場面> --out <jsonl> --start 0 --max 10 [--ms 100]
// まとめ:npx tsx scripts/branch-test.ts judge <jsonl>
import { appendFileSync, readFileSync } from "node:fs";
import { step, legalActions, pack, AK, aKind, aIndex, aTarget, CARDS, cloneGame, type GameState, type Action } from "../src/engine/index.ts";
import { determinize } from "../src/ai/belief.ts";
import { createCpu } from "../src/ai/cpu.ts";
import * as SC from "./scenes-20261215.ts";
import * as S2 from "./scenes-20261216.ts";
const opt = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
type Mv = [string, number?]; // [scenes の札の名前, 対象(0〜7)]。"終" はターン終了、"幻視" は派生
function act(g: GameState, [k, t]: Mv): Action {
  if (k === "終") return pack(AK.EndTurn);
  const [key, ow] = k === "幻視" ? ["幻視", -1] : SC.C[k], p = g.players[g.active];
  const a = legalActions(g).find((x) => aKind(x) === AK.PlayCard && CARDS[p.hand[aIndex(x)].defId].key === key && p.hand[aIndex(x)].owner === ow && (t === undefined || aTarget(x) === t));
  if (a === undefined) throw new Error(`打てない:${k}→${t}`); return a;
}
const mask = (m: number) => (g: GameState) => step(g, pack(AK.Mulligan, m)), play = (...m: Mv[]) => (g: GameState) => { for (const x of m) step(g, act(g, x)); };
// A = 開発者の打ち方、B = CPU の打ち方。途中から先は標準の CPU が両方の側を打つ
const T: Record<string, { what: string; make: () => GameState; a: (g: GameState) => void; b: (g: GameState) => void }> = {
  s1: { what: "マリガン:審判・有毒・死の分析を戻す / ネゲントロピー演算も戻す", make: SC.scene1, a: mask(0b10101), b: mask(0b10111) },
  s3: { what: "小さな守護者を先に / 毒の蔓延を先に", make: SC.scene3, a: play(["守護者"]), b: play(["蔓延"]) },
  s4: { what: "アイギスの攻撃を残す / 打つ", make: SC.scene4, a: play(["蔓延"], ["腐朽", 2], ["攻サ"], ["攻サ"], ["攻ニ"], ["終"]), b: play(["蔓延"], ["腐朽", 2], ["攻サ"], ["攻サ"], ["攻ニ"], ["攻ア"], ["終"]) },
  s5: { what: "死の分析・ネゲントロピー演算・アイギスの攻撃 / 旅の荷物を割る・海洋毒素→カレン・死の分析・攻撃2枚・幻視", make: SC.scene5, a: play(["死分", 0], ["ネゲ"], ["攻ア"], ["終"]), b: play(["旅", 7], ["海洋", 7], ["死分", 0], ["攻環"], ["攻ア"], ["幻視", 2], ["終"]) },
  s6: { what: "環行の攻撃を残す / 打つ", make: SC.scene6, a: play(["終"]), b: play(["攻環"], ["終"]) },
};
// 3つ以上の打ち方を同じ世界で比べる(2026-12-15 23:2x。⑤は人の間でも割れた:開発者=ネゲントロピー演算・A さん〈上位の人〉=海洋毒素→ユウハシュ・CPU=海洋毒素→カレン)
// npx tsx scripts/branch-test.ts multi5 --out <jsonl> …/まとめ:npx tsx scripts/branch-test.ts judgem <jsonl>
type Mk = [string, number, number?]; // [カードの key、持ち主(人の札は -1)、対象]。["解放", 覚醒体, 対象]・["終", -1]
const playK = (...m: Mk[]) => (g: GameState) => { for (const [k, ow, t] of m) {
  const p = g.players[g.active], a = legalActions(g).find((x) => k === "終" ? aKind(x) === AK.EndTurn : k === "解放" ? aKind(x) === AK.Burst && aIndex(x) === ow && (t === undefined || aTarget(x) === t)
    : aKind(x) === AK.PlayCard && CARDS[p.hand[aIndex(x)].defId].key === k && p.hand[aIndex(x)].owner === ow && (t === undefined || aTarget(x) === t));
  if (a === undefined) throw new Error(`打てない:${k}@${ow}→${t}`); step(g, a); } };
const [DEATH, A1, KK, SUCK, ATK, A3, N4, K2, D2, SUN, C1, C2] = ["死の分析", "アイギス/1", "解放", "吸う", "攻撃", "アイギス/3", "ニムフィーア/4", "環行・ラモンナ/2②", "ドゥルセイン/3②", "迫る太陽", "クレメンタイン/1①", "クレメンタイン/2"];
// side = どちらの勝率を数えるか(既定 0)
export const M: Record<string, { make: () => GameState; side?: 0 | 1; lines: Record<string, (g: GameState) => void> }> = {
  // ランク戦の記録2 通算ターン7(開発者・行動力6)
  multi7: { make: S2.scene7, lines: {
    "死の分析・硬化・吸う・環行軌跡、魂喰らいは残す(開発者)": playK([DEATH, -1, 0], [A1, 0], [KK, 2], [SUCK, -1, 2], [ATK, 0], [A3, 2, 4], [K2, 2, 4], ["終", -1]),
    "開発者の手+魂喰らいも打つ": playK([DEATH, -1, 0], [A1, 0], [KK, 2], [SUCK, -1, 2], [ATK, 0], [A3, 2, 4], [K2, 2, 4], [D2, 2], ["終", -1]),
    "死の分析・硬化・毒の蔓延、環行は解放しない": playK([DEATH, -1, 0], [A1, 0], [N4, 1], [ATK, 0], ["終", -1]),
    "死の分析・硬化・毒の蔓延、環行を解放して凝視と魂喰らいも打つ": playK([DEATH, -1, 0], [A1, 0], [KK, 2], [N4, 1], [ATK, 0], [A3, 2, 4], [D2, 2], ["終", -1]),
    "死の分析・吸う・毒の蔓延でアイギスは出血で落とす(Carbon)": playK([DEATH, -1, 0], [SUCK, -1, 2], [N4, 1], [KK, 2], [ATK, 0], [A3, 2, 4], ["終", -1]),
  } },
  // multi7 で一番上だった線の得が「毒の蔓延」か「環行の解放を次のターンに残す事」かを分ける(2026-12-16 12:4x)
  multi7b: { make: S2.scene7, lines: {
    "開発者の手": playK([DEATH, -1, 0], [A1, 0], [KK, 2], [SUCK, -1, 2], [ATK, 0], [A3, 2, 4], [K2, 2, 4], ["終", -1]),
    "解放を残す・吸うと環行軌跡": playK([DEATH, -1, 0], [A1, 0], [SUCK, -1, 2], [ATK, 0], [K2, 2, 4], ["終", -1]),
    "解放を残す・懲悪と聖なる骨肉": playK([DEATH, -1, 0], [A1, 0], ["サルバドル/2①", 3], ["サルバドル/2②", 3], [ATK, 0], ["終", -1]),
    "解放を残す・毒の蔓延": playK([DEATH, -1, 0], [A1, 0], [N4, 1], [ATK, 0], ["終", -1]),
  } },
  // 同 通算ターン4(A さん・行動力4)
  multi4a: { make: S2.scene4a, side: 1, lines: {
    "迫る太陽・多重投影・硬化(A さん)": playK([SUN, -1, 5], [C1, 5], [ATK, 6], [KK, 6], [A1, 4], [ATK, 6], [ATK, 7], ["終", -1]),
    "迫る太陽・心理的絞殺でアイギスを倒す": playK([SUN, -1, 5], [C2, 5, 0], [ATK, 6], [KK, 6], [ATK, 6], [ATK, 7], ["終", -1]),
    "心理的絞殺・多重投影・硬化でアイギスを倒す": playK([C1, 5], [C2, 5, 0], [ATK, 6], [KK, 6], [A1, 4], [ATK, 6], [ATK, 7], ["終", -1]),
  } },
  multi5: { make: SC.scene5, lines: {
    "ネゲ・攻環と旅を残す(開発者)": play(["死分", 0], ["ネゲ"], ["攻ア"], ["終"]),
    "ネゲ・旅を残す": play(["死分", 0], ["ネゲ"], ["攻環"], ["攻ア"], ["終"]),
    "ネゲ・全部使う": play(["旅", 7], ["死分", 0], ["ネゲ"], ["攻環"], ["攻ア"], ["幻視", 2], ["終"]),
    "海洋→カレン・旅を残す": play(["海洋", 7], ["死分", 0], ["攻環"], ["攻ア"], ["終"]),
    "海洋→カレン・全部使う(CPU)": play(["旅", 7], ["海洋", 7], ["死分", 0], ["攻環"], ["攻ア"], ["幻視", 2], ["終"]),
    "海洋→ユウハシュ・旅を残す": play(["海洋", 6], ["死分", 0], ["攻環"], ["攻ア"], ["終"]),
    "海洋→ユウハシュ・全部使う": play(["旅", 7], ["海洋", 6], ["死分", 0], ["攻環"], ["攻ア"], ["幻視", 2], ["終"]),
  } },
};
if (process.argv[2] === "judgem") {
  const R = readFileSync(process.argv[3], "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { scene: string; p: number; r: number[] });
  const names = Object.keys(M[R[0].scene].lines), n = R.length, av = names.map((_, i) => R.reduce((s, x) => s + x.r[i], 0) / n);
  const z = Number(opt("--z", "1.96")); // 比べる組が多い時は広げる(3組なら 2.39)
  console.log(`${n}組`); names.forEach((s, i) => console.log(`${i} ${s}:${(100 * av[i]).toFixed(1)}%`));
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) { const d = av[i] - av[j], sd = Math.sqrt(R.reduce((s, x) => s + (x.r[i] - x.r[j] - d) ** 2, 0) / n); console.log(`  ${i}−${j}:${(100 * d).toFixed(1)} ±${(100 * z * sd / Math.sqrt(n)).toFixed(1)}`); }
} else if (M[process.argv[2]]) {
  const id = process.argv[2], t = M[id], st = Number(opt("--start", "0")), n = Number(opt("--max", "10")), ms = Number(opt("--ms", "100"));
  for (let p = st; p < st + n; p++) {
    const me = t.side ?? 0, w = determinize(t.make(), me, 1000003 * (p + 1)), r: number[] = [];
    for (const f of Object.values(t.lines)) { const g = cloneGame(w), bots = [createCpu({ timeMs: ms }), createCpu({ timeMs: ms })]; f(g); for (let k = 0; g.winner === -1 && k < 3000; k++) step(g, bots[g.active](g)); r.push(g.winner === me ? 1 : g.winner === 1 - me ? 0 : 0.5); }
    appendFileSync(opt("--out", "/tmp/branch.jsonl"), JSON.stringify({ scene: id, p, r }) + "\n"); console.log(id, p, r.join(" "));
  }
} else if (process.argv[2] === "judge") {
  const m = new Map<string, [number, number][]>(); for (const l of readFileSync(process.argv[3], "utf8").split("\n")) if (l) { const r = JSON.parse(l); (m.get(r.scene) ?? m.set(r.scene, []).get(r.scene)!).push([r.a, r.b]); }
  for (const [k, v] of m) { const n = v.length, av = (i: 0 | 1) => v.reduce((s, x) => s + x[i], 0) / n, d = av(0) - av(1), sd = Math.sqrt(v.reduce((s, x) => s + (x[0] - x[1] - d) ** 2, 0) / n); console.log(`${k} ${T[k].what}\n  ${n}組:A ${(100 * av(0)).toFixed(1)}% B ${(100 * av(1)).toFixed(1)}% 差 ${(100 * d).toFixed(1)} ±${(196 * sd / Math.sqrt(n)).toFixed(1)}`); }
} else {
  const id = process.argv[2], t = T[id], st = Number(opt("--start", "0")), n = Number(opt("--max", "10")), ms = Number(opt("--ms", "100"));
  for (let p = st; p < st + n; p++) {
    const w = determinize(t.make(), 0, 1000003 * (p + 1)), r: number[] = [];
    for (const f of [t.a, t.b]) { const g = cloneGame(w), bots = [createCpu({ timeMs: ms }), createCpu({ timeMs: ms })]; f(g); for (let k = 0; g.winner === -1 && k < 3000; k++) step(g, bots[g.active](g)); r.push(g.winner === 0 ? 1 : g.winner === 1 ? 0 : 0.5); }
    appendFileSync(opt("--out", "/tmp/branch.jsonl"), JSON.stringify({ scene: id, p, a: r[0], b: r[1] }) + "\n"); console.log(id, p, r.join(" "));
  }
}
