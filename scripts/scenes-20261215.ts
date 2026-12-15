// 開発者のプレイング指南(2026-12-15 19:53 の試合)の場面を engine に作る。手の比べ方は branch-test.ts
import { newGame, makeCard, cardId, CARDS, CHAR_LIST, su, ss, U, S, CardFlag, type GameState, type Team, type CardInst } from "../src/engine/index.ts";
import { POISON_DECK } from "../src/verify/teams.ts";
const KO = "湖畔の回想";
export const OPP: Team = { chars: ["サンガー", "ティンクト", "ユウハシュ", "カレン"], keyOrders: [KO, "純白の出会い"], fates: ["記憶螺旋", "幸運の時", "信仰の力", "旅の荷物"] };
const A = 0, N = 1, K = 2, V = 3; // アイギス・ニムフィーア・環行・サルバドル
export const C: Record<string, [string, number]> = { 攻ア: ["攻撃", A], 攻ニ: ["攻撃", N], 攻環: ["攻撃", K], 攻サ: ["攻撃", V], 審判: ["サルバドル/3", V], 骨肉: ["サルバドル/2②", V], ネゲ: ["環行・ラモンナ/3", K], 有毒: ["ニムフィーア/3", N], 蔓延: ["ニムフィーア/4", N], 海洋: ["ニムフィーア/2", N], 守護者: ["アイギス/0", A], 凝視: ["アイギス/3", A], 腐朽: ["腐朽の贈り物", -1], 死分: ["死の分析", -1], 旅: ["旅の荷物", -1], 後: ["後の先", -1] };
type Row = [number, number, number, [S, number][]?]; // ライフ・狂気・シールド・状態
export function build(turn: number, ap: number, apMax: number, hand: string[], used: string[], me: Row[], op: Row[], opHand: number, opUsed: [string, number][], hist: [number, string, number][], fates: [number, string][] = []): GameState {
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
  return g;
}

const me2: Row[] = [[105, 23, 0], [72, 28, 0], [106, 20, 0], [117, 22, 0, [[S.Entangle, 1]]]], op2: Row[] = [[119, 30, 9], [96, 30, 0], [99, 30, 0], [83, 50, 0]];
const ou2: [string, number][] = [["カレン/0", 7], [KO, -1], ["サンガー/2", 4]], oh2: [number, string, number][] = [[1, "カレン/0", 7], [1, "サンガー/2", 4]];
const ou4: [string, number][] = [...ou2, ["攻撃", 4], ["攻撃", 5], ["ユウハシュ/4", 6]], h4: [number, string, number][] = [...oh2, [2, "アイギス/0", 0], [2, "ニムフィーア/4", 1], [3, "ユウハシュ/4", 6]], us4 = ["守護者", "蔓延", "腐朽", "攻サ", "攻サ", "攻ニ"];
const op4: Row[] = [[86, 81, 0, [[S.Poison, 6]]], [84, 68, 0, [[S.Poison, 6]]], [79, 53, 0, [[S.Poison, 10]]], [71, 68, 0, [[S.Poison, 6]]]];
export const scene1 = (): GameState => { // マリガン
  const g = newGame([POISON_DECK, OPP], 5, 1); g.active = 0; const p = g.players[0], all = p.hand.concat(p.deck);
  p.hand = ["審判", "ネゲ", "有毒", "蔓延", "死分"].map((k) => { const [key, ow] = C[k]; return all.splice(all.findIndex((c) => CARDS[c.defId].key === key && c.owner === ow), 1)[0]; }); p.deck = all; return g;
};
export const scene3 = () => build(2, 6, 3, ["攻サ", "攻サ", "攻ア", "ネゲ", "蔓延", "守護者", "腐朽", "死分"], ["後"], me2, op2, 2, ou2, oh2);
export const scene4 = () => build(2, 6, 3, ["攻サ", "攻サ", "攻ニ", "攻ア", "ネゲ", "蔓延", "腐朽", "死分"], ["後", "守護者"], me2.map((r, i): Row => (i === 0 ? [105, 23, 0, [[S.Taunt, 1]]] : r)), op2, 2, ou2, [...oh2, [2, "アイギス/0", 0]]);
export const scene5 = () => build(4, 4, 4, ["攻環", "攻ア", "骨肉", "ネゲ", "海洋", "凝視", "旅", "死分"], us4, [[85, 43, 0], [64, 63, 0], [98, 34, 0], [109, 76, 0]], op4, 4, ou4, h4, [[K, "腐朽の贈り物"]]);
export const scene6 = () => build(4, 0, 4, ["攻環", "骨肉", "海洋", "凝視", "旅"], [...us4, "死分", "ネゲ", "攻ア"], [[85, 73, 0], [64, 73, 0], [98, 64, 0], [109, 86, 0]], [[76, 86, 0, [[S.Poison, 6]]], ...op4.slice(1)], 4, ou4, [...h4, [4, "環行・ラモンナ/3", K]], [[K, "腐朽の贈り物"], [A, "死の分析"]]);
void N; void V; void CHAR_LIST;
