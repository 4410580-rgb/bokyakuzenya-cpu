// ネットワークの自己対戦(Carbon E0 2026-12-15 の案。Playout Cap Randomization)
// npx tsx scripts/selfplay-net.ts <試合数> <開始の番号> --w <重み.bin> --out <jsonl> [--full 2400] [--fast 300] [--p 0.25]
// ・25% の手だけ深く読み(ルートのノイズあり)、その手の訪問分布 pis とルートの価値 qs だけを学習に使う。残りは浅く読んで進める
// ・通算6ターン目までは訪問数に比例して手を選ぶ
// ・編成:環境デッキ9+毒デッキの組(半分は1枚崩す)30%・毒デッキ 対 制限付きの編成 20%・全キャラ/全カードが出る編成 50%(初版がランダム編成に弱かったので、Carbon の案の 35・25・40 から変えた)
//   環境デッキの組は乱数で独立に引く(v6 は番号の式のせいで 36通りのうち 9通りしか当たらなかった。2026-12-15 E)
// 1試合1行(selfplay-log.ts と同じ形+qs)。同じ id は飛ばすので続きから再開できる
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { newGame, step, legalActions, type Team, type Side, type Action } from "../src/engine/index.ts";
import { nextU32 } from "../src/engine/rng.ts";
import { actionSemKey, revealsInfo } from "../src/ai/puct.ts";
import { searchNet, netMulligan, type NetSearchResult } from "../src/ai/netpuct.ts";
import { loadNet } from "../src/ai/net.ts";
import { chooseMulligan } from "../src/ai/mulligan.ts";
import { randomTeam, tierTeam, varyTeam, POISON_DECK, META_DECKS } from "../src/verify/teams.ts";

const n = Number(process.argv[2] ?? 4), start = Number(process.argv[3] ?? 0);
const opt = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = opt("--out", "data/selfplay-net.jsonl"), FULL = Number(opt("--full", "2400")), FAST = Number(opt("--fast", "300")), PF = Number(opt("--p", "0.25")), BASE = Number(opt("--base", "1000000"));
// --roll net:葉でロールアウトを回して、終わった盤面をネットワークで評価する(ハイブリッド構成)。--mull 2|3:ネットワークのマリガン(自分の何ターン目の始めで評価するか。0 は今までの物)
const ROLL = (opt("--roll", "") || undefined) as "net" | undefined, MULL = Number(opt("--mull", "0"));
const b = readFileSync(opt("--w", "data/net/iter0.bin")), net = loadNet(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
// 制限(開発者 2026-12-15 16:21:デバフ全体解除は不可・オジール不可。カーシアは仮)
const BAN = new Set(["オジール", "ティンクト", "カーシア", "貴族の杖"]);
const allowed = (t: Team) => ![...t.chars, ...t.keyOrders, ...t.fates].some((x) => BAN.has(x));
const META = [...Object.values(META_DECKS), POISON_DECK];
const done = new Set<number>();
if (existsSync(out)) for (const l of readFileSync(out, "utf8").split("\n")) if (l) done.add(JSON.parse(l).id);

export function pairing(id: number): { kind: string; teams: [Team, Team] } {
  let s = Math.imul(id + 1, 2654435761) >>> 0 || 1;
  for (let i = 0; i < 4; i++) s = nextU32(s);
  const r = () => (s = nextU32(s)), u = () => r() / 4294967296;
  const x = u();
  let a: Team, c: Team, kind: string;
  if (x < 0.3) { kind = "meta"; a = varyTeam(META[r() % META.length], r()); c = varyTeam(META[r() % META.length], r()); }
  else if (x < 0.5) { kind = "poison"; a = POISON_DECK; const tier = u() < 0.5; do c = tier ? tierTeam(r()) : randomTeam(r()); while (!allowed(c)); }
  else { kind = "wide"; a = u() < 0.4 ? tierTeam(r()) : randomTeam(r()); c = u() < 0.4 ? tierTeam(r()) : randomTeam(r()); }
  return { kind, teams: r() & 1 ? [c, a] : [a, c] };
}

for (let id = start; id < start + n; id++) {
  if (done.has(id)) continue;
  const { kind, teams } = pairing(id), seed = BASE + id, firstSide = (id & 1) as Side;
  const g = newGame(teams, seed, firstSide), actions: Action[] = [], pis: [number, [number, number][]][] = [], qs: [number, number][] = [];
  let rs = Math.imul(seed, 2246822519) >>> 0 || 1;
  const u = () => (rs = nextU32(rs)) / 4294967296;
  const keep: (NetSearchResult["child"])[] = [null, null]; let turn = -1;
  const t0 = performance.now();
  for (let k = 0; g.winner === -1 && k < 4000; k++) {
    if (g.phase === 1) { const a = MULL ? netMulligan(g, net, { starts: MULL, seed: seed + g.active }) : chooseMulligan(g, { turns: 1 }); actions.push(a); step(g, a); continue; }
    const acts = legalActions(g), me = g.active;
    if (g.turn !== turn) { keep[0] = keep[1] = null; turn = g.turn; }
    let a = acts[0], r: NetSearchResult | null = null;
    if (acts.length > 1) {
      const full = u() < PF;
      // 深く読む手は、浅い木の残りとノイズなしの訪問を混ぜないため、木を作り直す
      r = searchNet(g, { net, maxIters: full ? FULL : FAST, rootNoise: full ? 0.25 : 0, skipForced: true, roll: ROLL, seed: (rs = nextU32(rs)) }, full ? null : keep[me]);
      const ns = acts.map((x) => r!.root.edges.get(actionSemKey(g, x))?.n ?? 0);
      if (full) { pis.push([actions.length, acts.map((x, i) => [x, ns[i]] as [number, number]).filter((x) => x[1] > 0)]); qs.push([actions.length, Math.round(r.value * 1000) / 1000]); }
      a = r.action;
      if (g.turn <= 6) { const ks = acts.map((x) => actionSemKey(g, x)), n1 = ns.map((v, i) => (ks.indexOf(ks[i]) === i ? v : 0)); let x = u() * n1.reduce((p, q) => p + q, 0); for (let i = 0; i < acts.length; i++) { x -= n1[i]; if (x < 0) { a = acts[i]; break; } } }
    }
    const ch = r ? r.root.edges.get(actionSemKey(g, a))?.child ?? null : null;
    keep[me] = ch && !revealsInfo(g, a) ? ch : null;
    actions.push(a); step(g, a);
  }
  appendFileSync(out, JSON.stringify({ id, kind, seed, teams, firstSide, winner: g.winner, turns: g.turn, actions, pis, qs }) + "\n");
  console.log(`id ${id}: ${kind} winner=${g.winner} turns=${g.turn} moves=${actions.length} full=${pis.length} ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
