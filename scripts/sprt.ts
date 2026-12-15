// 新旧の直接対決を SPRT で打ち切る(Neon C0 2往復目 [Q2] の計測の決まり)
// ・ミラー(同じ編成)・同じシード・先後入れ替えのペア(2試合)。2-0 を W、0-2 を L、1-1 は除外
// ・二項 SPRT:H0 p=0.50、H1 p=0.60、α=β=0.05 → LLR = 0.1823·W − 0.2231·L。+2.94 で A を採用・−2.94 で棄却・上限 150ペア(決着しなければシンプルな方を残す)
// ・アルゴリズム・評価の比較は固定反復数(it=400)。1検証=1変更
// npx tsx scripts/sprt.ts <A> <B> --out data/sprt-<名前>.jsonl [--part k/n] [--max 150] [--start 0]
//   A・B:"puct:it=400" "puct:it=400,fpu=0.2" "puct1:it=400"(v1)"beam:w=16"。puct の指定:it・ms・fpu(none|数)・pw(base/mul)・rollout・c・scale・h・mull・reuse=0・value=blend
//   --part k/n:2コアで2本並べる時、ペア番号 ≡ k (mod n) だけを受け持つ(同じ --out に書き、両方の結果で判定する)
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { newGame, step, type GameState, type Action, type Team, type Side } from "../src/engine/index.ts";
import { beamMove } from "../src/ai/beam.ts";
import { createPuctBot, puctMove, type PuctBotOpts } from "../src/ai/puct.ts";
import { puctMove as puctMoveV1 } from "../src/ai/puct_v1.ts";
import { createNetBot } from "../src/ai/netpuct.ts";
import { loadNet } from "../src/ai/net.ts";
import { createCpu } from "../src/ai/cpu.ts";
import { loadFrp } from "../src/ai/frp.ts";
import { randomTeam, varyTeam, POISON_DECK, META_DECKS } from "../src/verify/teams.ts";

const [aSpec, bSpec] = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = opt("--out", "data/sprt.jsonl");
const [pk, pn] = opt("--part", "0/1").split("/").map(Number);
const maxPairs = Number(opt("--max", "150")), start = Number(opt("--start", "0"));
// --fixed:途中で打ち切らずに決めた数だけ回す(GitHub Actions ランナーで台を分けて回す時。判定は scripts/sprt-judge.ts でまとめて)
const fixed = process.argv.includes("--fixed");
// --pool meta:編成を環境デッキ9つ+毒デッキから順に(ミラー)。既定 random(ランダム編成のミラー)
const pool = opt("--pool", "random");
const META = [POISON_DECK, ...Object.values(META_DECKS)];

const floats = (f: string) => { const b = readFileSync(f); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
type Bot = (g: GameState) => Action;
function bot(spec: string): Bot {
  const [kind, rest] = spec.split(":");
  const o: Record<string, string> = Object.fromEntries((rest ?? "").split(",").filter(Boolean).map((x) => x.split("=")));
  const it = o.it ? Number(o.it) : undefined, ms = o.ms ? Number(o.ms) : undefined;
  if (kind === "beam") return (g) => beamMove(g, { width: Number(o.w ?? 16) });
  if (kind === "puct1") return (g) => puctMoveV1(g, { maxIters: it, timeMs: ms });
  // cpu:標準の CPU(cpu.ts)。cpu:ms=200 / cpu:ms=200,ver=prev(ベースライン CPU)
  if (kind === "cpu") return createCpu({ timeMs: ms, maxIters: it, version: (o.ver as "new" | "prev") ?? undefined });
  // net:w=重みのファイル(Float32 の並び)。ロールアウトなし(netpuct.ts)
  if (kind === "net") {
    const b = readFileSync(o.w); const net = loadNet(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
    return createNetBot({ net, maxIters: it, timeMs: ms, cPuct: o.c ? Number(o.c) : undefined, fpu: o.fpu ? Number(o.fpu) : undefined, fpuRoot: o.fpur ? Number(o.fpur) : undefined, mulliganTurns: o.mull ? (Number(o.mull) as 1 | 2) : undefined, skipForced: o.skip === "1", netMull: o.nmull ? Number(o.nmull) : undefined, oppPw: o.opw === "1", evalBlend: o.blend ? Number(o.blend) : undefined, frp: o.frp ? loadFrp(floats(o.frp)) : undefined, roll: (o.roll as "old" | "net") ?? undefined, policyTemp: o.ptemp ? Number(o.ptemp) : undefined });
  }
  if (kind !== "puct") throw new Error(spec);
  const opts: PuctBotOpts = {
    maxIters: it, timeMs: ms,
    fpuReduction: o.fpu === undefined ? undefined : o.fpu === "none" ? null : Number(o.fpu),
    pwBase: o.pw ? Number(o.pw.split("/")[0]) : undefined, pwMul: o.pw ? Number(o.pw.split("/")[1]) : undefined,
    rolloutMode: (o.rollout as "greedy" | "softmax") ?? undefined,
    cPuct: o.c ? Number(o.c) : undefined, valueScale: o.scale ? Number(o.scale) : undefined,
    horizon: (o.h as "v1" | "v2" | "v3") ?? undefined, prior: (o.prior as "v1" | "hold" | "tree_hold") ?? undefined, mulliganTurns: o.mull ? (Number(o.mull) as 1 | 2) : undefined,
    valueModel: (o.value as "hand" | "blend") ?? undefined, valueSet: (o.vset as "cur" | "prev") ?? undefined,
    determinize: o.arch ? { archetype: Number(o.arch) } : undefined,
    lethal: o.lethal === "1" ? true : undefined,
  };
  if (o.reuse === "0") return (g) => puctMove(g, opts);
  return createPuctBot(opts);
}

function readAll() {
  const byPair = new Map<number, number[]>();
  if (existsSync(out)) for (const l of readFileSync(out, "utf8").split("\n")) if (l) {
    const r = JSON.parse(l);
    if (r.a !== aSpec || r.b !== bSpec) continue;
    const v = byPair.get(r.pair) ?? []; v[r.game] = r.win; byPair.set(r.pair, v);
  }
  return byPair;
}
function judge(byPair: Map<number, number[]>) {
  let W = 0, L = 0, D = 0, n = 0;
  for (const v of byPair.values()) {
    if (v[0] === undefined || v[1] === undefined) continue;
    n++;
    const s = v[0] + v[1];
    if (s >= 2) W++; else if (s <= 0) L++; else D++;
  }
  const llr = 0.1823 * W - 0.2231 * L;
  const verdict = llr >= 2.94 ? "採用" : llr <= -2.94 ? "棄却" : n >= maxPairs ? "上限(シンプルな方を残す)" : null;
  return { W, L, D, n, llr, verdict };
}

for (let p = start; p < start + maxPairs; p++) {
  if (p % pn !== pk) continue;
  const all = readAll();
  const j = judge(all);
  if (j.verdict && !fixed) { console.log(`判定済み:${j.verdict} W=${j.W} L=${j.L} 1-1=${j.D} LLR=${j.llr.toFixed(2)}`); break; }
  const done = all.get(p) ?? [];
  // --pool metavar:環境デッキを少し崩した物(実戦の改造の代わり。キーオーダーか運命の札を1枚だけ、半分の確率でランダムな札に替える。編成読みの過学習を見る)
  const team: Team = pool === "meta" ? META[p % META.length] : pool === "metavar" ? varyTeam(META[p % META.length], 91000 + p) : randomTeam(60000 + p);
  for (const gi of [0, 1]) {
    if (done[gi] !== undefined) continue;
    const aSide = gi as Side;
    const g = newGame([team, team], 770000 + p, 0);
    const A = bot(aSpec), B = bot(bSpec);
    let k = 0;
    while (g.winner === -1 && k < 4000) { step(g, (g.active === aSide ? A : B)(g)); k++; }
    const win = g.winner === aSide ? 1 : g.winner === 2 || g.winner === -1 ? 0.5 : 0;
    appendFileSync(out, JSON.stringify({ a: aSpec, b: bSpec, pair: p, game: gi, win, turns: g.turn }) + "\n");
  }
  const j2 = judge(readAll());
  console.log(`pair ${p}:W=${j2.W} L=${j2.L} 1-1=${j2.D}(${j2.n}ペア)LLR=${j2.llr.toFixed(2)}${j2.verdict ? " → " + j2.verdict : ""}`);
}
