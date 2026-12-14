// 毒デッキの打ち方の比較(開発者 2026-12-14 20:34):
//  A(ふだん):毒の蔓延・聖なる骨肉をターンの最後に打つ → 次のターンの環行・ラモンナの狂気解放で蔓延・骨肉を拾う(上級者 CPU の打ち方のまま)
//  C(相手にデバフ解除役がいる時。開発者 20:36):B の 3 の後に、アイギスの狂気解放(永遠の瞳:15ダメージ+昏睡)をデバフ解除役へ
//  B:そのターンの最後に 毒の蔓延 → ニムフィーアの狂気解放(毒2倍)→ ニムフィーア3(敵全員の毒を発動)→ 次のターンのラモンナ解放で 3 と蔓延を拾い、3 をもう一度
// B が打てる局面(自分のターンの初めに:手札に蔓延と3・行動力が足りる・ニムフィーアの狂気60以上〈このターンに100へ届く見込み〉・環行・ラモンナが生きている)が初めて来た所で、
// 同じ局面から A と B を K 回ずつ打ち進め(毎回 決定化して山札の順番・相手の見えない札を変える)、勝率を比べる。両側とも上級者 CPU/相手はビーム
// npx tsx scripts/poison-line.ts <試合数> <開始の番号> [--k 8] [--out data/poison-line.jsonl]
import { appendFileSync } from "node:fs";
import { newGame, step, legalActions, aKind, aIndex, aTarget, AK, CARDS, CHAR_LIST, gu, alive, unitsOf, effCost, U, cloneGame, type GameState, type Action, type Side, type Team } from "../src/engine/index.ts";
import { beamMove } from "../src/ai/beam.ts";
import { poisonPilotMove } from "../src/ai/pilots/poison.ts";
import { determinize } from "../src/ai/belief.ts";
import { POISON_DECK, tierTeam, randomTeam } from "../src/verify/teams.ts";

const n = Number(process.argv[2] ?? 4), start = Number(process.argv[3] ?? 0);
const opt = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const K = Number(opt("--k", "8")), out = opt("--out", "data/poison-line.jsonl"), W = 8;

const charKey = (g: GameState, u: number) => CHAR_LIST[g.charIds[u]].key;
const unitOf = (g: GameState, side: Side, key: string) => unitsOf(side).find((u) => charKey(g, u) === key && alive(g, u));
const handIdx = (g: GameState, side: Side, key: string) => g.players[side].hand.findIndex((c) => CARDS[c.defId].key === key && (c.owner < 0 || alive(g, c.owner)));
const playOf = (g: GameState, key: string) => legalActions(g).find((a) => aKind(a) === AK.PlayCard && CARDS[g.players[g.active].hand[aIndex(a)].defId].key === key);

/** B が打てるか(自分のターンの初め) */
function feasible(g: GameState, side: Side): boolean {
  const nim = unitOf(g, side, "ニムフィーア");
  if (nim === undefined || gu(g, nim, U.Madness) < 60 || unitOf(g, side, "環行・ラモンナ") === undefined) return false;
  const p = g.players[side], i4 = handIdx(g, side, "ニムフィーア/4"), i3 = handIdx(g, side, "ニムフィーア/3");
  if (i4 < 0 || i3 < 0) return false;
  return p.ap >= effCost(g, side, p.hand[i4]) + effCost(g, side, p.hand[i3]);
}

/** B のターン:蔓延・3 を打てなくしたクローンで上級者 CPU に選ばせ(ニムフィーアの狂気解放を選んだら終わりの扱い)、終わろうとした所で 蔓延 → 解放 → 3 → 終了 */
// デバフ解除役(味方のデバフを消せる敵)
const CLEANSERS = new Set(["ティンクト", "ドール", "レーア", "オルラ", "オジール", "ムシェット"]);
const cleanserOf = (g: GameState, side: Side) => unitsOf((side ^ 1) as Side).find((u) => alive(g, u) && CLEANSERS.has(charKey(g, u)));

/** 返り値:ニムフィーアの狂気解放を打てたか */
function playLineB(g: GameState, side: Side, aegis = false): number {
  let burst = 0;
  const turn = g.turn;
  for (let k = 0; k < 60 && g.winner === -1 && g.active === side && g.turn === turn; k++) {
    if (g.pending) { step(g, poisonPilotMove(g, { width: W })); continue; }
    const view = cloneGame(g);
    for (const c of view.players[side].hand) if (["ニムフィーア/4", "ニムフィーア/3"].includes(CARDS[c.defId].key)) c.costMod += 99;
    const nim = unitOf(view, side, "ニムフィーア");
    let a = poisonPilotMove(view, { width: W });
    if (aKind(a) === AK.Burst && nim !== undefined && aIndex(a) === nim) a = legalActions(g).find((x) => aKind(x) === AK.EndTurn)!;
    if (aKind(a) !== AK.EndTurn) { step(g, a); continue; }
    // 最後の3手
    const m = playOf(g, "ニムフィーア/4"); if (m !== undefined) step(g, m);
    while (g.pending && g.winner === -1) step(g, poisonPilotMove(g, { width: W }));
    const nu = unitOf(g, side, "ニムフィーア");
    const b = nu === undefined ? undefined : legalActions(g).find((x) => aKind(x) === AK.Burst && aIndex(x) === nu);
    if (b !== undefined && g.winner === -1) { step(g, b); burst = 1; }
    while (g.pending && g.winner === -1) step(g, poisonPilotMove(g, { width: W }));
    const t3 = g.winner === -1 ? playOf(g, "ニムフィーア/3") : undefined; if (t3 !== undefined) step(g, t3);
    while (g.pending && g.winner === -1) step(g, poisonPilotMove(g, { width: W }));
    if (aegis && g.winner === -1) {
      const ag = unitOf(g, side, "アイギス"), cl = cleanserOf(g, side);
      const ab = ag === undefined || cl === undefined ? undefined : legalActions(g).find((x) => aKind(x) === AK.Burst && aIndex(x) === ag && aTarget(x) === cl);
      if (ab !== undefined) step(g, ab);
      while (g.pending && g.winner === -1) step(g, poisonPilotMove(g, { width: W }));
    }
    if (g.winner === -1 && g.active === side) step(g, legalActions(g).find((x) => aKind(x) === AK.EndTurn)!);
    return burst;
  }
  return burst;
}

/** 最後まで打ち進める。返り値:[勝ったか, 次の自分のターンにラモンナが狂気解放したか, 決着のターン] */
function finish(g: GameState, side: Side): [number, number, number] {
  const turn = g.turn;
  let ramBurst = 0;
  for (let k = 0; k < 4000 && g.winner === -1; k++) {
    let a: Action;
    if (g.active === side) {
      a = poisonPilotMove(g, { width: W });
      if (aKind(a) === AK.Burst && g.turn <= turn + 2 && charKey(g, aIndex(a)) === "環行・ラモンナ") ramBurst = 1;
    } else a = beamMove(g, { width: W });
    step(g, a);
  }
  return [g.winner === side ? 1 : g.winner === 2 || g.winner === -1 ? 0.5 : 0, ramBurst, g.turn];
}

for (let id = start; id < start + n; id++) {
  const side = (id & 1) as Side;
  const opp: Team = id % 3 === 0 ? randomTeam(880000 + id) : tierTeam(880000 + id);
  const g = newGame((side === 0 ? [POISON_DECK, opp] : [opp, POISON_DECK]) as [Team, Team], 660000 + id, (id >> 1) & 1 ? 1 : 0);
  let manenUsed = 0, lastTurn = -1, found = false;
  for (let k = 0; k < 4000 && g.winner === -1; k++) {
    if (g.phase === 0 && !g.pending && g.active === side && g.turn !== lastTurn) {
      lastTurn = g.turn;
      if (feasible(g, side)) { found = true; break; }
    }
    const a = g.active === side ? poisonPilotMove(g, { width: W }) : beamMove(g, { width: W });
    if (g.active === side && aKind(a) === AK.PlayCard && CARDS[g.players[side].hand[aIndex(a)].defId].key === "ニムフィーア/4") manenUsed++;
    step(g, a);
  }
  if (!found) { appendFileSync(out, JSON.stringify({ id, found: false, winner: g.winner === side ? 1 : 0, turns: g.turn }) + "\n"); console.log(`id ${id}: B を打てる局面なし`); continue; }
  const ag = unitOf(g, side, "アイギス");
  const withC = cleanserOf(g, side) !== undefined && ag !== undefined && gu(g, ag, U.Madness) >= 80;
  const res: Record<string, number[][]> = { A: [], B: [], C: [] };
  let burstB = 0;
  for (let r = 0; r < K; r++) {
    for (const line of (withC ? ["A", "B", "C"] : ["A", "B"]) as ("A" | "B" | "C")[]) {
      const w = determinize(g, side, 7700 + r * 2 + id * 131);
      if (line !== "A") { const b = playLineB(w, side, line === "C"); if (line === "B") burstB += b; }
      res[line].push(finish(w, side));
    }
  }
  const mean = (xs: number[][], i: number) => xs.reduce((s, x) => s + x[i], 0) / xs.length;
  const enemy = unitsOf((side ^ 1) as Side).filter((u) => alive(g, u));
  const rec = {
    id, found: true, turn: g.turn, manenUsed, apMax: g.players[side].apMax,
    enemyAlive: enemy.length, enemyHp: enemy.reduce((s, u) => s + gu(g, u, U.Hp) + gu(g, u, U.Shield), 0),
    ramMad: gu(g, unitOf(g, side, "環行・ラモンナ")!, U.Madness),
    cleanser: cleanserOf(g, side) !== undefined ? charKey(g, cleanserOf(g, side)!) : null, nimMad: gu(g, unitOf(g, side, "ニムフィーア")!, U.Madness), burstB: burstB / K,
    A: mean(res.A, 0), B: mean(res.B, 0), C: withC ? mean(res.C, 0) : null, ramA: mean(res.A, 1), ramB: mean(res.B, 1), turnsA: mean(res.A, 2), turnsB: mean(res.B, 2), k: K,
  };
  appendFileSync(out, JSON.stringify(rec) + "\n");
  console.log(`id ${id}: ターン ${rec.turn} 蔓延 ${manenUsed}回目まで A ${rec.A.toFixed(2)} B ${rec.B.toFixed(2)}`);
}
