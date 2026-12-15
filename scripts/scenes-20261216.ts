// ランク戦の記録2(2026-12-15 毒デッキ 対 A さん)の分岐2つを engine に作る。手の比べ方は branch-test.ts(multi7・multi4a)
import { newGame, makeCard, cardId, CARDS, CHAR_LIST, su, ss, gu, U, S, CardFlag, type GameState, type Team, type CardInst } from "../src/engine/index.ts";
import { POISON_DECK } from "../src/verify/teams.ts";
export const OPP2: Team = { chars: ["アイギス", "クレメンタイン", "ドゥルセイン", "キャティグラ"], keyOrders: ["銀嶺の覚悟", "回帰の扉を越え"], fates: ["死の分析", "迫る太陽", "巨人の刃", "隠世の輪廻"] };
type K = [string, number]; // カードの key と持ち主(0〜7。人の札は -1)
type Row = [number, number, number, ([S, number][])?, string?]; // ライフ・狂気・シールド・状態・運命の札
interface Spec { turn: number; ap: [number, number]; apMax: [number, number]; hand: [K[], K[]]; gone: [K[], K[]]; units: Row[]; prevHp: (number | null)[]; hist: [number, string, number][] }
/** gone = 使った・捨てた札(山札にも手札にも無い物)。hand と gone を抜いた残りが山札になる */
function make(s: Spec): GameState {
  const g = newGame([POISON_DECK, OPP2], 5, 0);
  g.phase = 0; g.turn = s.turn; g.round = Math.ceil(s.turn / 2); g.active = s.turn % 2 === 1 ? 0 : 1;
  for (const side of [0, 1] as const) {
    const p = g.players[side], all = p.hand.concat(p.deck).filter((c) => CARDS[c.defId].key !== "後の先");
    p.turnsTaken = side === 0 ? Math.ceil(s.turn / 2) : Math.floor(s.turn / 2); p.ap = s.ap[side]; p.apMax = s.apMax[side];
    const take = ([key, ow]: K): CardInst => { const i = all.findIndex((c) => CARDS[c.defId].key === key && c.owner === ow); if (i < 0) throw new Error(`山札に無い:${key}@${ow}`); return all.splice(i, 1)[0]; };
    for (const k of s.gone[side]) { const c = take(k), d = CARDS[c.defId]; if (d.kind === "keyOrder") p.returnPool.push(c); if (d.kind !== "attack" && d.kind !== "skill") p.revealed.push(c.defId); }
    p.hand = s.hand[side].map(take); p.deck = all; for (const c of p.hand) c.flags &= ~CardFlag.KnownToEnemy;
  }
  s.units.forEach(([hp, mad, sh, st, fate], u) => {
    su(g, u, U.Hp, hp); su(g, u, U.Madness, mad); su(g, u, U.Shield, sh); su(g, u, U.CurTurnHp, hp); su(g, u, U.PrevTurnHp, s.prevHp[u] ?? CHAR_LIST[g.charIds[u]].hp);
    for (const [k, v] of st ?? []) ss(g, u, k, v);
    if (fate) { su(g, u, U.FateDefId, cardId(fate)); su(g, u, U.FateRegistered, 1); }
  });
  for (const [t, key, ow] of s.hist) { const id = cardId(key); g.players[ow >> 2].skillHistory.push((t << 18) | id); g.players[(ow >> 2) ^ 1].enemyLastSkillDefId = id; }
  void gu; void makeCard;
  return g;
}
const A0 = "アイギス/0", A1 = "アイギス/1", A3 = "アイギス/3", N2 = "ニムフィーア/2", N3 = "ニムフィーア/3", N4 = "ニムフィーア/4", K1 = "環行・ラモンナ/2①", K2 = "環行・ラモンナ/2②", K3 = "環行・ラモンナ/3", V1 = "サルバドル/2①", V2 = "サルバドル/2②";
const C1 = "クレメンタイン/1①", CB = "クレメンタイン/1②", C2 = "クレメンタイン/2", D1 = "ドゥルセイン/3①", D2 = "ドゥルセイン/3②", X = "キャティグラ/X", at = "攻撃";
/** 通算ターン7(開発者・行動力6)。0054 */
export const scene7 = () => make({ turn: 7, ap: [6, 0], apMax: [6, 6],
  hand: [[[at, 0], [V1, 3], [V2, 3], [K2, 2], [K3, 2], [N4, 1], [A1, 0], ["死の分析", -1], ["吸う", -1], ["回帰の扉を越え", -1]], [[at, 4], [X, 7], [A0, 4], [A3, 4]]],
  gone: [[["腐朽の贈り物", -1], ["旅の荷物", -1], ["小さな願い", -1], [at, 0], [at, 1], [at, 1], [at, 2], [at, 2], [at, 3], [A0, 0], [A3, 0], [K1, 2], [N2, 1], [N3, 1]],
    [["巨人の刃", -1], ["迫る太陽", -1], ["死の分析", -1], ["銀嶺の覚悟", -1], [D1, 6], [at, 4], [at, 7], [at, 7], [at, 6], [at, 6], [C1, 5], [CB, 5], [C2, 5], [A1, 4]]],
  units: [[7, 10, 0, [[S.Bleed, 13]]], [65, 82, 0, [[S.Bleed, 13]], "腐朽の贈り物"], [90, 100, 0, [[S.Bleed, 13]]], [116, 72, 0, [[S.Bleed, 13]], "腐朽の贈り物"],
    [41, 100, 0, [[S.ComaResist, 1], [S.Taunt, 1], [S.Barrier, 3]], "死の分析"], [78, 64, 0, [[S.Poison, 8]], "迫る太陽"], [77, 51, 0, [[S.Poison, 8]]], [78, 100, 0, [[S.Poison, 4]], "巨人の刃"]],
  prevHp: [7, 80, 90, 116, 71, 94, 93, 96],
  hist: [[2, D1, 6], [3, A0, 0], [4, C1, 5], [4, A1, 4], [5, K1, 2], [5, A3, 0], [5, D2, 2], [6, CB, 5], [6, C2, 5]] });
/** 通算ターン4(A さん・行動力4)。0025 */
export const scene4a = () => make({ turn: 4, ap: [0, 4], apMax: [5, 4],
  hand: [[[at, 2], [K1, 2], [K2, 2], ["小さな願い", -1]], [[at, 7], [at, 6], [at, 6], [X, 7], [C1, 5], [C2, 5], [CB, 5], [A1, 4], ["迫る太陽", -1]]],
  gone: [[["腐朽の贈り物", -1], ["旅の荷物", -1], [at, 1], [at, 2], [A0, 0], [at, 3], [at, 0]], [["巨人の刃", -1], [D1, 6], [at, 4], [at, 7]]],
  units: [[91, 70, 0, [[S.Taunt, 1]]], [84, 60, 0, [], "腐朽の贈り物"], [106, 60, 0], [120, 60, 0, [], "腐朽の贈り物"], [71, 70, 0], [94, 33, 0, [[S.Poison, 4]]], [93, 93, 0, [[S.Poison, 4]]], [96, 54, 0, [[S.Poison, 4]], "巨人の刃"]],
  prevHp: [111, 84, 106, 120, 91, 98, 97, 100],
  hist: [[2, D1, 6], [3, A0, 0]] });
