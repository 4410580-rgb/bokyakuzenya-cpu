// 開発者のプレイ画面(2026-12-15 19:53・毒デッキ 後攻 対 サンガー・ティンクト・ユウハシュ・カレン)を engine に作り、今の CPU と折衷の CPU に手を聞く
// npx tsx scripts/ask-20261215.ts 湖畔の回想 2000 1,2,3,4,5,6
import { readFileSync } from "node:fs";
import { newGame, step, legalActions, cloneGame, makeCard, cardId, CARDS, CHAR_LIST, su, ss, U, S, CardFlag, aKind, aIndex, aTarget, aChoice, AK, type GameState, type Action, type Team, type CardInst } from "../src/engine/index.ts";
import { searchPuct, actionSemKey, revealsInfo } from "../src/ai/puct.ts";
import { searchNet } from "../src/ai/netpuct.ts";
import { loadNet } from "../src/ai/net.ts";
import { chooseMulligan } from "../src/ai/mulligan.ts";
import { POISON_DECK } from "../src/verify/teams.ts";
const KO = process.argv[2] ?? "湖畔の回想", MS = Number(process.argv[3] ?? 3000), only = process.argv[4]?.split(",");
const OPP: Team = { chars: ["サンガー", "ティンクト", "ユウハシュ", "カレン"], keyOrders: [KO, "純白の出会い"], fates: ["記憶螺旋", "幸運の時", "信仰の力", "旅の荷物"] };
const b = readFileSync("data/net/iter1.bin"), net = loadNet(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
const A = 0, N = 1, K = 2, V = 3; // アイギス・ニムフィーア・環行・サルバドル
const C: Record<string, [string, number]> = { 攻ア: ["攻撃", A], 攻ニ: ["攻撃", N], 攻環: ["攻撃", K], 攻サ: ["攻撃", V], 審判: ["サルバドル/3", V], 骨肉: ["サルバドル/2②", V], ネゲ: ["環行・ラモンナ/3", K], 有毒: ["ニムフィーア/3", N], 蔓延: ["ニムフィーア/4", N], 海洋: ["ニムフィーア/2", N], 守護者: ["アイギス/0", A], 凝視: ["アイギス/3", A], 腐朽: ["腐朽の贈り物", -1], 死分: ["死の分析", -1], 旅: ["旅の荷物", -1], 後: ["後の先", -1] };
type Row = [number, number, number, [S, number][]?]; // ライフ・狂気・シールド・状態
function build(turn: number, ap: number, apMax: number, hand: string[], used: string[], me: Row[], op: Row[], opHand: number, opUsed: [string, number][], hist: [number, string, number][], fates: [number, string][] = []): GameState {
  const g = newGame([POISON_DECK, OPP], 5, 1);
  g.phase = 0; g.turn = turn; g.round = Math.ceil(turn / 2); g.active = 0;
  const p = g.players[0], q = g.players[1];
  p.turnsTaken = turn / 2; q.turnsTaken = turn / 2; p.ap = ap; p.apMax = apMax; q.ap = 0; q.apMax = apMax + 1;
  const all = p.hand.concat(p.deck); p.hand = []; p.deck = [];
  const take = (k: string): CardInst => { const [key, ow] = C[k]; if (key === "後の先") return makeCard(g, cardId(key), -1); const i = all.findIndex((c) => CARDS[c.defId].key === key && c.owner === ow); if (i < 0) throw new Error("山札に無い:" + k); return all.splice(i, 1)[0]; };
  for (const k of used) if (k !== "後") take(k);
  p.hand = hand.map(take); p.deck = all;
  const qa = q.hand.concat(q.deck); for (const [k, ow] of opUsed) { const i = qa.findIndex((c) => CARDS[c.defId].key === k && c.owner === ow); if (i < 0) throw new Error("相手の山札に無い:" + k); const c = qa.splice(i, 1)[0]; if (CARDS[c.defId].kind === "keyOrder") { q.revealed.push(c.defId); q.returnPool.push(c); } }
  q.hand = qa.slice(0, opHand); q.deck = qa.slice(opHand); for (const c of q.hand) c.flags &= ~CardFlag.KnownToEnemy;
  [...me, ...op].forEach(([hp, mad, sh, st], u) => { su(g, u, U.Hp, hp); su(g, u, U.Madness, mad); su(g, u, U.Shield, sh); su(g, u, U.CurTurnHp, hp); su(g, u, U.PrevTurnHp, CHAR_LIST[g.charIds[u]].hp); for (const [s, v] of st ?? []) ss(g, u, s, v); });
  for (const [t, key, ow] of hist) { const id = cardId(key), pl = g.players[ow >> 2]; pl.skillHistory.push((t << 18) | id); if (ow < 4 && t === turn) { pl.lastSkillDefId = id; pl.lastSkillOwner = ow; pl.skillsPlayed++; } g.players[(ow >> 2) ^ 1].enemyLastSkillDefId = id; }
  for (const [u, k] of fates) { su(g, u, U.FateDefId, cardId(k)); su(g, u, U.FateRegistered, 1); p.revealed.push(cardId(k)); }
  console.log(`  [確認] 手札${p.hand.length} 山札${p.deck.length} / 相手 手札${q.hand.length} 山札${q.deck.length}`);
  return g;
}
const nm = (u: number) => CHAR_LIST[g0.charIds[u]].name; let g0: GameState;
function say(g: GameState, a: Action): string { g0 = g; const k = aKind(a), t = aTarget(a), to = t >= 0 ? `→${nm(t)}` : ""; if (k === AK.EndTurn) return "ターン終了"; if (k === AK.Burst) return `${nm(aIndex(a))}の狂気解放${to}`; if (k === AK.Pending) return `選ぶ:${CARDS[g.pending!.options[aIndex(a)]].name}`; const c = g.players[g.active].hand[aIndex(a)], d = CARDS[c.defId]; return `${d.kind === "attack" ? nm(c.owner) + "の攻撃" : d.name}${to}${d.choices ? `(選択${aChoice(a) + 1})` : ""}`; }
function ask(title: string, g: GameState) {
  console.log(`■ ${title}`);
  for (const [who, f] of [["今のCPU", (x: GameState, sd: number) => searchPuct(x, { timeMs: MS, seed: sd })], ["新しいCPU", (x: GameState, sd: number) => searchNet(x, { net, timeMs: MS, skipForced: true, roll: "net", seed: sd })]] as const) {
    const lines = new Map<string, number>(); let top = "";
    for (let sd = 1; sd <= 3; sd++) {
      const x = cloneGame(g), L: string[] = [];
      for (let k = 0; k < 14 && x.active === 0 && x.winner === -1; k++) {
        const r = f(x, sd * 1000 + k) as any;
        if (k === 0 && sd === 1) { const R = new Map<number, [Action, any]>(); for (const a of legalActions(x)) { const e = r.root.edges.get(actionSemKey(x, a)); if (e) R.set(e.key, [a, e]); } const tot = [...R.values()].reduce((s, y) => s + y[1].n, 0) || 1; top = [...R.values()].sort((p, q) => q[1].n - p[1].n).slice(0, 4).map(([a, e]) => `${say(x, a)} ${(100 * e.n / tot).toFixed(0)}%(勝率 ${(50 + 50 * e.w / Math.max(1, e.n)).toFixed(0)})`).join(" / "); }
        L.push(say(x, r.action)); const draws = revealsInfo(x, r.action); if (draws && aKind(r.action) !== AK.EndTurn && x.players[0].deck.length) { const y = cloneGame(x); step(y, r.action); if (y.players[0].deck.length < x.players[0].deck.length) { L.push("(引くのでここまで)"); break; } }
        step(x, r.action);
      }
      const s = L.join(" → "); lines.set(s, (lines.get(s) ?? 0) + 1);
    }
    console.log(`  ${who} 最初の1手:${top}`); for (const [s, n] of lines) console.log(`    ×${n} ${s}`);
  }
}
const on = (k: string) => !only || only.includes(k);
if (on("1")) {
  const g = newGame([POISON_DECK, OPP], 5, 1); g.active = 0; const p = g.players[0], all = p.hand.concat(p.deck); const h = ["審判", "ネゲ", "有毒", "蔓延", "死分"]; p.hand = h.map((k) => { const [key, ow] = C[k]; return all.splice(all.findIndex((c) => CARDS[c.defId].key === key && c.owner === ow), 1)[0]; }); p.deck = all;
  console.log("■ ① マリガン"); for (const turns of [1, 2] as (1 | 2)[]) { const r: string[] = []; for (let s = 1; s <= 4; s++) { const m = aIndex(chooseMulligan(g, { turns, seed: s * 7919, samples: 24 })); r.push(h.filter((_, i) => m >> i & 1).join("・") || "なし"); } const d = aIndex(chooseMulligan(g, { turns })); console.log(`  ${turns}ターン先まで:ふだんの設定で戻す=${h.filter((_, i) => d >> i & 1).join("・") || "なし"} / 念入り4回=${r.join(" | ")}`); }
}
const me2: Row[] = [[105, 23, 0], [72, 28, 0], [106, 20, 0], [117, 22, 0, [[S.Entangle, 1]]]], op2: Row[] = [[119, 30, 9], [96, 30, 0], [99, 30, 0], [83, 50, 0]];
const ou2: [string, number][] = [["カレン/0", 7], [KO, -1], ["サンガー/2", 4]], oh2: [number, string, number][] = [[1, "カレン/0", 7], [1, "サンガー/2", 4]];
if (on("2")) ask("② 自分の1ターン目の始め(後の先を使う前・行動力3)", build(2, 3, 3, ["攻サ", "攻サ", "ネゲ", "蔓延", "後", "腐朽"], [], me2, op2, 2, ou2, oh2));
if (on("3")) ask("③ 後の先の後(行動力6)", build(2, 6, 3, ["攻サ", "攻サ", "攻ア", "ネゲ", "蔓延", "守護者", "腐朽", "死分"], ["後"], me2, op2, 2, ou2, oh2));
if (on("4")) { const m: Row[] = me2.map((r, i) => i === 0 ? [105, 23, 0, [[S.Taunt, 1]]] : r); ask("④ 小さな守護者の後(行動力6)", build(2, 6, 3, ["攻サ", "攻サ", "攻ニ", "攻ア", "ネゲ", "蔓延", "腐朽", "死分"], ["後", "守護者"], m, op2, 2, ou2, [...oh2, [2, "アイギス/0", 0]])); }
const ou4: [string, number][] = [...ou2, ["攻撃", 4], ["攻撃", 5], ["ユウハシュ/4", 6]], h4: [number, string, number][] = [...oh2, [2, "アイギス/0", 0], [2, "ニムフィーア/4", 1], [3, "ユウハシュ/4", 6]], us4 = ["守護者", "蔓延", "腐朽", "攻サ", "攻サ", "攻ニ"];
const op4: Row[] = [[86, 81, 0, [[S.Poison, 6]]], [84, 68, 0, [[S.Poison, 6]]], [79, 53, 0, [[S.Poison, 10]]], [71, 68, 0, [[S.Poison, 6]]]];
if (on("5")) ask("⑤ 2ターン目の始め(行動力4)", build(4, 4, 4, ["攻環", "攻ア", "骨肉", "ネゲ", "海洋", "凝視", "旅", "死分"], us4, [[85, 43, 0], [64, 63, 0], [98, 34, 0], [109, 76, 0]], op4, 4, ou4, h4, [[K, "腐朽の贈り物"]]));
{
  const g = build(4, 4, 4, ["攻環", "攻ア", "骨肉", "ネゲ", "海洋", "凝視", "旅", "死分"], us4, [[85, 43, 0], [64, 63, 0], [98, 34, 0], [109, 76, 0]], op4, 4, ou4, h4, [[K, "腐朽の贈り物"]]); g0 = g;
  for (const [who, f] of [["今のCPU", (x: GameState, sd: number) => searchPuct(x, { timeMs: 3000, seed: sd })], ["新しいCPU", (x: GameState, sd: number) => searchNet(x, { net, timeMs: 3000, skipForced: true, roll: "net", seed: sd })]] as const) {
    const out: string[] = [];
    for (const u of [4, 5, 6, 7]) { const a = legalActions(g).find((y) => aKind(y) === AK.PlayCard && CARDS[g.players[0].hand[aIndex(y)].defId].key === "ニムフィーア/2" && aTarget(y) === u)!; const v: number[] = []; for (let sd = 1; sd <= 3; sd++) { const x = cloneGame(g); step(x, a); const r = f(x, sd * 977) as any; let n = 0, w = 0; for (const e of r.root.edges.values()) { n += e.n; w += e.w; } v.push(50 + 50 * w / n); } out.push(`${nm(u)} ${(v.reduce((p, q) => p + q, 0) / 3).toFixed(2)}%(${Math.min(...v).toFixed(2)}〜${Math.max(...v).toFixed(2)})`); }
    console.log(who, out.join(" / "));
  }
}
