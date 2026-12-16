// 人のプレイの最適化を探す(開発者 2026-12-16 13:04「人間のプレイの更なる最適化を検証して」)
// ランク戦の記録2 の開発者の全ターンで、人の手・手作りの候補・人の手の順番を変えた物・CPU が出した手を、同じ世界で打ち比べて絞り込む
//   gen  --out <json>                       候補を作る
//   eval --cands <json> --out <jsonl> --start N --max n --ms 100 [--seed 0]   p 番目の世界=ターン p%7・世界 floor(p/7)
//   judge <jsonl> --cands <json> [--top 20 --next <json>] [--z 1.96]           まとめと、次の段に残す候補
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { step, legalActions, cloneGame, makeCard, cardId, aKind, aIndex, aTarget, pack, AK, CARDS, CardFlag, gu, gs, U, S, type GameState, type CardInst } from "../src/engine/index.ts";
import { determinize } from "../src/ai/belief.ts";
import { createCpu } from "../src/ai/cpu.ts";
import { build } from "./replay-check-ranked2.ts";
import { scene7 } from "./scenes-20261216.ts";
const opt = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };

type Tok = [string, number, number]; // カードの key(狂気解放は "解放")・持ち主(人の札は -1)・対象(-1=なし)
type H = [string, number, number?]; // 手札:key・持ち主・消費の増減
const A = "攻撃", A0 = "アイギス/0", A1 = "アイギス/1", A3 = "アイギス/3", N2 = "ニムフィーア/2", N3 = "ニムフィーア/3", N4 = "ニムフィーア/4", K1 = "環行・ラモンナ/2①", K2 = "環行・ラモンナ/2②", K3 = "環行・ラモンナ/3", V1 = "サルバドル/2①", V2 = "サルバドル/2②", V3 = "サルバドル/3";
const C1 = "クレメンタイン/1①", CB = "クレメンタイン/1②", C2 = "クレメンタイン/2", D0 = "ドゥルセイン/1", D1 = "ドゥルセイン/3①", D2 = "ドゥルセイン/3②", X = "キャティグラ/X", X1 = "キャティグラ/2①", X2 = "キャティグラ/2②";
const FU = "腐朽の贈り物", TA = "旅の荷物", SI = "死の分析", SU = "吸う", NE = "小さな願い", KA = "回帰の扉を越え", GE = "幻視", KK = "解放";
const full = (chars: string[][], o: number): H[] => chars.flatMap((s, i) => [[A, o + i], [A, o + i], ...s.map((k): H => [k, o + i])] as H[]);
const MINE = full([[A0, A1, A3], [N2, N3, N4], [K1, K2, K3], [V1, V2, V3]], 0), THEIRS = full([[A0, A1, A3], [C1, CB, C2], [D0, D1, D2], [X, X1, X2]], 4);
const less = (all: H[], gone: H[]): H[] => { const r = all.slice(); for (const g of gone) { const i = r.findIndex((c) => c[0] === g[0] && c[1] === g[1]); if (i < 0) throw new Error(`無い:${g}`); r.splice(i, 1); } return r; };
interface Spec { from: string; name: string; hand: H[]; deck: H[]; opp: H[]; hist: [number, string, number][]; seen: [string[], string[]]; human: Tok[]; extra?: [string, Tok[]][] }
const myAll: H[] = [...MINE, [KA, -1], [NE, -1], [FU, -1], [TA, -1], [SI, -1], [SU, -1]], opAll: H[] = [...THEIRS, ["銀嶺の覚悟", -1], [KA, -1], [SI, -1], ["迫る太陽", -1], ["巨人の刃", -1], ["隠世の輪廻", -1]];
const h1: H[] = [[A, 2], [A, 1], [K2, 2], [FU, -1], [TA, -1]];
const h3: H[] = [[A, 3], [A, 0], [K1, 2], [K2, 2], [A0, 0], [TA, -1], [NE, -1]], g3: H[] = [[FU, -1], [A, 1], [A, 2]];
const h5: H[] = [[A, 2], [V1, 3], [K2, 2], [N3, 1], [N2, 1], [A1, 0], [A3, 0], [NE, -1]], g5: H[] = [...g3, [TA, -1], [A0, 0], [A, 3], [A, 0], [K1, 2]];
const o3: H[] = [["巨人の刃", -1], [D1, 6], [A, 4], [A, 7]], o5: H[] = [...o3, ["迫る太陽", -1], [C1, 5], [A1, 4], [A, 6], [A, 6], [A, 7]];
export const SPECS: Spec[] = [
  { from: "0003", name: "1ターン目", hand: h1, deck: less(myAll, h1), opp: opAll, hist: [], seen: [[], []],
    human: [[FU, -1, 3], [A, 1, -1], [A, 2, -1]],
    extra: [["攻撃は2枚とも残す", [[FU, -1, 3]]], ["攻撃は環行だけ", [[FU, -1, 3], [A, 2, -1]]], ["攻撃はニムフィーアだけ", [[FU, -1, 3], [A, 1, -1]]], ["腐朽を環行に", [[FU, -1, 2], [A, 1, -1], [A, 2, -1]]], ["環行軌跡を打つ", [[K2, 2, 4], [A, 1, -1], [A, 2, -1]]]] },
  { from: "0017", name: "2ターン目", hand: h3, deck: less(myAll, [...h3, ...g3]), opp: less(opAll, o3), hist: [[2, D1, 6]], seen: [[FU], ["巨人の刃"]],
    human: [[A0, 0, -1], [TA, -1, 3], [FU, -1, 1], [A, 3, -1], [A, 0, -1]],
    extra: [["旅の荷物を使わず現実模倣と環行軌跡", [[A0, 0, -1], [K1, 2, -1], [K2, 2, 4], [A, 3, -1], [A, 0, -1]]], ["小さな守護者を残す", [[TA, -1, 3], [FU, -1, 1], [A, 3, -1], [A, 0, -1]]], ["2枚目の腐朽を環行に", [[A0, 0, -1], [TA, -1, 3], [FU, -1, 2], [A, 3, -1], [A, 0, -1]]], ["旅の荷物を幻視に", [[A0, 0, -1], [TA, -1, 4], [GE, -1, 2], [K1, 2, -1], [K2, 2, 4], [A, 3, -1], [A, 0, -1]]]] },
  { from: "0039", name: "3ターン目(現実模倣で魂喰らいを取った後)", hand: [...h5, [D2, 2, -3]], deck: less(myAll, [...h5, ...g5]), opp: less(opAll, o5), hist: [[2, D1, 6], [3, A0, 0], [4, C1, 5], [4, A1, 4], [5, K1, 2]], seen: [[FU, TA], ["巨人の刃", "迫る太陽"]],
    human: [[A3, 0, 7], [KK, 0, 4], [NE, -1, 2], [A, 2, -1], [D2, 2, -1]],
    extra: [["昏睡をキャティグラ・倦怠をアイギス", [[A3, 0, 4], [KK, 0, 7], [NE, -1, 2], [A, 2, -1], [D2, 2, -1]]], ["昏睡をクレメンタイン", [[A3, 0, 7], [KK, 0, 5], [NE, -1, 2], [A, 2, -1], [D2, 2, -1]]], ["硬化と環行軌跡", [[A1, 0, -1], [K2, 2, 4], [KK, 0, 4], [NE, -1, 2], [A, 2, -1], [D2, 2, -1]]], ["硬化と海洋毒素", [[A1, 0, -1], [N2, 1, 4], [KK, 0, 4], [NE, -1, 2], [A, 2, -1], [D2, 2, -1]]], ["小さな願いを残す", [[A3, 0, 7], [KK, 0, 4], [A, 2, -1], [D2, 2, -1]]]] },
  { from: "0054", name: "4ターン目", hand: [], deck: [], opp: [], hist: [], seen: [[], []],
    human: [[SI, -1, 0], [A1, 0, -1], [KK, 2, -1], [SU, -1, 2], [A, 0, -1], [A3, 2, 4], [K2, 2, 4]],
    extra: [["毒の蔓延・解放は残す", [[SI, -1, 0], [A1, 0, -1], [N4, 1, -1], [A, 0, -1]]], ["毒の蔓延・解放もする", [[SI, -1, 0], [A1, 0, -1], [KK, 2, -1], [N4, 1, -1], [A, 0, -1], [A3, 2, 4], [D2, 2, -1]]], ["解放を残す・吸うと環行軌跡", [[SI, -1, 0], [A1, 0, -1], [SU, -1, 2], [A, 0, -1], [K2, 2, 4]]], ["解放を残す・懲悪と聖なる骨肉", [[SI, -1, 0], [A1, 0, -1], [V1, 3, -1], [V2, 3, -1], [A, 0, -1]]]] },
  { from: "0078", name: "5ターン目(現実模倣で凝視を取った後)", hand: [[A, 3], [V1, 3], [V2, 3, -1], [V3, 3], [K2, 2], [K3, 2], [A3, 2, -3], [D2, 2, -3], [N4, 1], [KA, -1]],
    deck: less(less(MINE, [[K1, 2], [K2, 2]]), full([[A0, A1, A3]], 0)), opp: [[X2, 7], [D0, 6], [D2, 6], [A3, 4], [KA, -1], [A, 5], ["隠世の輪廻", -1]],
    hist: [[5, K1, 2], [6, CB, 5], [6, C2, 5], [7, A1, 0], [7, A3, 2], [7, K2, 2], [8, X, 7], [8, A0, 4], [8, X1, 7], [9, K1, 2]], seen: [[FU, TA, NE, SI, SU], ["巨人の刃", "迫る太陽", SI, "銀嶺の覚悟"]],
    human: [[D2, 2, -1], [V1, 3, -1], [A3, 2, 5], [V2, 3, -1], [V2, 3, -1], [KK, 3, -1], [A, 3, -1], [KA, -1, -1]],
    extra: [["解放を最初に", [[KK, 3, -1], [D2, 2, -1], [V1, 3, -1], [A3, 2, 5], [V2, 3, -1], [V2, 3, -1], [A, 3, -1], [KA, -1, -1]]],
      ["ランダムを全部先に打ってからアイギスを倒す", [[KK, 3, -1], [V1, 3, -1], [V2, 3, -1], [V2, 3, -1], [D2, 2, -1], [A, 3, -1], [A3, 2, 4], [KA, -1, -1]]],
      ["魂喰らい・攻撃・懲悪の後に凝視", [[KK, 3, -1], [D2, 2, -1], [A, 3, -1], [V1, 3, -1], [A3, 2, 5], [V2, 3, -1], [V2, 3, -1], [KA, -1, -1]]],
      ["アイギスを倒さない(魂喰らいを残す)", [[KK, 3, -1], [V1, 3, -1], [V2, 3, -1], [V2, 3, -1], [A3, 2, 5], [KA, -1, -1]]],
      ["魂喰らいを最後に(履歴に残す)", [[KK, 3, -1], [V1, 3, -1], [V2, 3, -1], [V2, 3, -1], [A3, 2, 5], [A, 3, -1], [D2, 2, -1], [KA, -1, -1]]],
      ["回帰の扉を残す", [[D2, 2, -1], [V1, 3, -1], [A3, 2, 5], [V2, 3, -1], [V2, 3, -1], [KK, 3, -1], [A, 3, -1]]]] },
  { from: "0103", name: "6ターン目", hand: [[A, 3], [A, 2], [V1, 3], [V2, 3], [K3, 2], [GE, -1]], deck: [[A, 2], [A, 3], [V3, 3]],
    opp: [[X2, 7], [D0, 6], [D1, 6], ...full([[C1, CB, C2]], 5), [A, 6], [A, 6], [D0, 6], [A, 7], [X2, 7], [X1, 7], [X, 7], ...full([[A0, A1, A3]], 4)],
    hist: [[5, K1, 2], [7, A1, 0], [7, A3, 2], [7, K2, 2], [8, X, 7], [8, A0, 4], [8, X1, 7], [9, K1, 2], [9, D2, 2], [9, V1, 3], [9, A3, 2], [9, V2, 3], [9, V2, 3], [10, D2, 6], [10, D2, 6]], seen: [[FU, TA, NE, SI, SU, KA], ["巨人の刃", "迫る太陽", SI, "銀嶺の覚悟", KA, "隠世の輪廻"]],
    human: [[GE, -1, 2], [A, 2, -1], [KK, 2, -1], [V2, 2, -1], [V2, 2, -1], [V1, 3, -1], [V2, 3, -1], [V2, 2, -1], [V2, 3, -1], [A, 3, -1]],
    extra: [["ネゲントロピー演算も打つ", [[GE, -1, 2], [A, 2, -1], [KK, 2, -1], [V2, 2, -1], [V2, 2, -1], [K3, 2, -1], [V1, 3, -1], [V2, 3, -1], [A, 3, -1]]], ["解放を残す", [[V1, 3, -1], [V2, 3, -1], [V2, 3, -1], [V2, 3, -1], [A, 3, -1], [A, 2, -1]]]] },
  { from: "0128", name: "7ターン目(最後)", hand: [[A, 3], [A, 3], [V2, 3], [V3, 3], [V3, 3], [GE, -1], [GE, -1], [GE, -1], [GE, -1], [GE, -1]], deck: [[A, 3], [A, 3], [V1, 3], [V2, 3]],
    opp: [[X, 7], [X2, 7], [A, 5], [A, 5], [A, 6], [D0, 6], [A, 7], [X2, 7], [X1, 7]], hist: [[11, V2, 2], [11, V1, 3], [11, V2, 3], [11, V2, 2], [11, V2, 3], [12, D0, 6], [12, C2, 5]], seen: [[FU, TA, NE, SI, SU, KA], ["巨人の刃", "迫る太陽", SI, "銀嶺の覚悟", KA, "隠世の輪廻"]],
    human: [[V3, 3, 7], [V2, 3, -1], [V2, 3, -1], [V2, 3, -1], [GE, -1, 3], [GE, -1, 3], [GE, -1, 3], [KK, 3, -1], [A, 3, -1], [GE, -1, 3], [A, 3, -1], [GE, -1, 3]],
    extra: [["審判を2回", [[V2, 3, -1], [V3, 3, 7], [V3, 3, 7], [GE, -1, 3], [GE, -1, 3], [GE, -1, 3], [KK, 3, -1], [A, 3, -1], [A, 3, -1]]], ["骨肉を先・審判は後", [[V2, 3, -1], [V2, 3, -1], [V2, 3, -1], [V3, 3, 7], [GE, -1, 3], [GE, -1, 3], [GE, -1, 3], [KK, 3, -1], [A, 3, -1], [A, 3, -1]]]] },
];

// ---------- A さんのターン(--set A。後手。勝率は A さんの勝率) ----------
const GI = "銀嶺の覚悟", SUN = "迫る太陽", BL = "巨人の刃", RI = "隠世の輪廻", at = (o: number): H => [A, o];
const u2: H[] = [at(7), at(4), [D1, 6], [C1, 5], [C2, 5], [CB, 5], [BL, -1], [SUN, -1]], u4: H[] = [at(7), at(6), at(6), [X, 7], [C1, 5], [C2, 5], [CB, 5], [A1, 4], [SUN, -1]], u6: H[] = [at(4), [X, 7], [C2, 5], [CB, 5], [A0, 4], [A3, 4], [SI, -1], [GI, -1]];
const d1: H[] = [[FU, -1], at(1), at(2)], d3: H[] = [...d1, [TA, -1], [A0, 0], at(3), at(0)], d5: H[] = [...d3, [K1, 2], [A3, 0], [NE, -1], at(2)];
const cle = full([[C1, CB, C2]], 5), seenD = [FU, TA, NE, SI, SU], seenA = [BL, SUN, SI, GI];
const h7: [number, string, number][] = [[5, K1, 2], [6, CB, 5], [6, C2, 5], [7, A1, 0], [7, A3, 2], [7, K2, 2]], h9: [number, string, number][] = [...h7, [8, X, 7], [8, A0, 4], [8, X1, 7], [9, K1, 2], [9, D2, 2], [9, V1, 3], [9, A3, 2], [9, V2, 3], [9, V2, 3]];
export const SPECS_A: Spec[] = [
  { from: "0010", name: "A さんの1ターン目(後の先の後)", hand: u2, deck: less(opAll, u2), opp: less(myAll, d1), hist: [], seen: [[FU], []],
    human: [[BL, -1, 7], [D1, 6, -1], [A, 4, -1], [A, 7, -1]],
    extra: [["迫る太陽と歓楽の飽食", [[SUN, -1, 5], [D1, 6, -1], [A, 4, -1], [A, 7, -1]]], ["迫る太陽・歓楽の飽食・多重投影", [[SUN, -1, 5], [D1, 6, -1], [C1, 5, -1], [A, 4, -1], [A, 7, -1]]], ["迫る太陽と巨人の刃", [[SUN, -1, 5], [BL, -1, 7], [A, 4, -1], [A, 7, -1]]], ["迫る太陽・巨人の刃・多重投影・狂乱の促進", [[SUN, -1, 5], [BL, -1, 7], [CB, 5, -1], [C1, 5, -1], [A, 4, -1], [A, 7, -1]]], ["巨人の刃・歓楽の飽食・多重投影", [[BL, -1, 7], [D1, 6, -1], [C1, 5, -1], [A, 4, -1], [A, 7, -1]]]] },
  { from: "0025", name: "A さんの2ターン目", hand: u4, deck: less(opAll, [...u4, ...o3]), opp: less(myAll, d3), hist: [[2, D1, 6], [3, A0, 0]], seen: [[FU], [BL]],
    human: [[SUN, -1, 5], [C1, 5, -1], [A, 6, -1], [KK, 6, -1], [A1, 4, -1], [A, 6, -1], [A, 7, -1]],
    extra: [["迫る太陽と心理的絞殺で倒す", [[SUN, -1, 5], [C2, 5, 0], [A, 6, -1], [KK, 6, -1], [A, 6, -1], [A, 7, -1]]], ["迫る太陽と、絞殺は倒した後の相手に", [[SUN, -1, 5], [A, 6, -1], [KK, 6, -1], [A, 6, -1], [A, 7, -1], [C2, 5, 0]]], ["心理的絞殺・多重投影・硬化で倒す", [[C1, 5, -1], [C2, 5, 0], [A, 6, -1], [KK, 6, -1], [A1, 4, -1], [A, 6, -1], [A, 7, -1]]]] },
  { from: "0047", name: "A さんの3ターン目", hand: u6, deck: less(opAll, [...u6, ...o5]), opp: less(myAll, d5), hist: [[2, D1, 6], [3, A0, 0], [4, C1, 5], [4, A1, 4], [5, K1, 2], [5, A3, 0], [5, D2, 2]], seen: [[FU, TA, NE], [BL, SUN]],
    human: [[GI, -1, 4], [SI, -1, 4], [CB, 5, -1], [C2, 5, 1]],
    extra: [["絞殺を環行に", [[GI, -1, 4], [SI, -1, 4], [CB, 5, -1], [C2, 5, 2]]], ["絞殺をサルバドルに", [[GI, -1, 4], [SI, -1, 4], [CB, 5, -1], [C2, 5, 3]]], ["絞殺でアイギスを倒す", [[GI, -1, 4], [SI, -1, 4], [CB, 5, -1], [C2, 5, 0]]], ["狂乱の促進を打たない", [[GI, -1, 4], [SI, -1, 4], [C2, 5, 1]]], ["絞殺でアイギスを倒して狂乱の促進は打たない", [[GI, -1, 4], [SI, -1, 4], [C2, 5, 0]]], ["銀嶺の覚悟を残す", [[SI, -1, 4], [CB, 5, -1], [C2, 5, 1]]], ["告死の魔弾", [[GI, -1, 4], [X, 7, -1]]]] },
  { from: "0066", name: "A さんの4ターン目", hand: [at(5), at(4), [X1, 7], [X, 7], [X2, 7], [D0, 6], [D2, 6], [A0, 4], [A3, 4]], deck: [[KA, -1], at(5), [RI, -1]], opp: [[V1, 3], [V2, 3, -1], [K3, 2], [N4, 1], [KA, -1], [D2, 2, -3], at(3), [V3, 3]], hist: h7, seen: [seenD, seenA],
    human: [[X, 7, -1], [KK, 4, 1], [KK, 7, -1], [A0, 4, -1], [A, 5, -1], [A, 4, -1], [X1, 7, -1]],
    extra: [["昏睡を環行に", [[X, 7, -1], [KK, 4, 2], [KK, 7, -1], [A0, 4, -1], [A, 5, -1], [A, 4, -1], [X1, 7, -1]]], ["昏睡をサルバドルに", [[X, 7, -1], [KK, 4, 3], [KK, 7, -1], [A0, 4, -1], [A, 5, -1], [A, 4, -1], [X1, 7, -1]]], ["回帰の扉を越えも使う", [[X, 7, -1], [KK, 4, 1], [KK, 7, -1], [A0, 4, -1], [A, 5, -1], [A, 4, -1], [X1, 7, -1], [KA, -1, -1]]], ["魂喰らいと凝視", [[D2, 6, -1], [A3, 4, 3], [KK, 4, 1], [KK, 7, -1], [A0, 4, -1], [A, 5, -1], [A, 4, -1]]]] },
  { from: "0090", name: "A さんの5ターン目", hand: [at(7), at(5), [X2, 7], [D0, 6], [D1, 6], [D2, 6], [D2, 6], [GE, -1], [RI, -1], [KA, -1]], deck: [...cle, at(6), at(6), [D0, 6], at(7), [X, 7], [X1, 7], [X2, 7]],
    opp: [[V2, 3, -1], [V3, 3], [K2, 2], [K3, 2], [N4, 1], ...less(MINE, [[K1, 2], [K2, 2]])], hist: h9, seen: [[...seenD, KA], seenA],
    human: [[A, 7, -1], [GE, -1, 6], [KK, 6, -1], [KK, 5, 2], [A, 5, -1], [D2, 6, -1], [D2, 6, -1], [KA, -1, -1], [RI, -1, 6]],
    extra: [["クレメンタインの解放をサルバドルに", [[A, 7, -1], [GE, -1, 6], [KK, 6, -1], [KK, 5, 3], [A, 5, -1], [D2, 6, -1], [D2, 6, -1], [KA, -1, -1], [RI, -1, 6]]], ["回帰の扉を越えを残す", [[A, 7, -1], [GE, -1, 6], [KK, 6, -1], [KK, 5, 2], [A, 5, -1], [D2, 6, -1], [D2, 6, -1], [RI, -1, 6]]]] },
  { from: "0117", name: "A さんの6ターン目", hand: [at(6), [X, 7], [X2, 7], [D0, 6], [D1, 6], [C1, 5], [C2, 5], [CB, 5]], deck: [at(5), at(5), at(6), [D0, 6], at(7), [X1, 7], [X2, 7]], opp: [[K3, 2], [V2, 2], [V2, 2], [V2, 3], at(2), at(3), [V3, 3]],
    hist: [...h9, [10, D2, 6], [10, D2, 6], [11, V2, 2], [11, V2, 2], [11, V1, 3], [11, V2, 3], [11, V2, 2], [11, V2, 3]], seen: [[...seenD, KA], [...seenA, KA, RI]],
    human: [[CB, 5, -1], [C1, 5, -1], [D1, 6, -1], [A, 6, -1], [KK, 6, -1], [D0, 6, 7], [C2, 5, 3]],
    extra: [["冥夢の帳をクレメンタインに", [[CB, 5, -1], [C1, 5, -1], [D1, 6, -1], [A, 6, -1], [KK, 6, -1], [D0, 6, 5], [C2, 5, 3]]], ["狂乱の促進を打たずに告死の魔弾", [[C1, 5, -1], [X, 7, -1], [A, 6, -1], [C2, 5, 3]]], ["絞殺と冥夢の帳の代わりに告死の魔弾", [[CB, 5, -1], [C1, 5, -1], [D1, 6, -1], [A, 6, -1], [KK, 6, -1], [X, 7, -1]]]] },
];
const SIDE: 0 | 1 = opt("--set", "dev") === "A" ? 1 : 0, LIST = SIDE ? SPECS_A : SPECS;

const REG = new Set(["keyOrder", "fate"]);
export function scene(i: number): GameState {
  const s = LIST[i];
  if (!SIDE && s.from === "0054") return scene7();
  const g = build(s.from); g.firstSide = 0; g.delayed = [];
  const mk = ([k, o, m]: H): CardInst => { const c = makeCard(g, cardId(k), o); if (m) c.costMod = m; if (REG.has(CARDS[c.defId].kind) && !CARDS[c.defId].derived) c.flags |= CardFlag.Registered; return c; };
  const first = !SIDE && i === 0, me = g.players[SIDE], op = g.players[1 - SIDE], nh = op.hand.length, n0 = [me.hand.length, me.deck.length, op.hand.length + op.deck.length];
  if (n0[0] !== s.hand.length || n0[1] !== s.deck.length || n0[2] !== s.opp.length) { if (!first) throw new Error(`${s.name}:枚数が合わない 記録${n0} 組んだ物${[s.hand.length, s.deck.length, s.opp.length]}`); }
  me.hand = s.hand.map(mk); me.deck = s.deck.map(mk);
  const pool = s.opp.map(mk), nn = first ? 5 : nh; op.hand = pool.slice(0, nn); op.deck = pool.slice(nn);
  if (first) op.hand.push(makeCard(g, cardId("後の先"), -1));
  for (const side of [0, 1] as const) for (const k of s.seen[side]) g.players[side].revealed.push(cardId(k));
  for (const [t, key, ow] of s.hist) { const id = cardId(key); g.players[ow >> 2].skillHistory.push((t << 18) | id); g.players[(ow >> 2) ^ 1].enemyLastSkillDefId = id; }
  return g;
}

const match = (g: GameState, [k, ow, t]: Tok) => { const p = g.players[g.active], L = legalActions(g).filter((x) => k === KK ? aKind(x) === AK.Burst && aIndex(x) === ow : aKind(x) === AK.PlayCard && CARDS[p.hand[aIndex(x)].defId].key === k && p.hand[aIndex(x)].owner === ow);
  return L.find((x) => t < 0 || aTarget(x) === t) ?? (t >= 0 && t >> 2 !== g.active ? L.find((x) => aTarget(x) < 8 && aTarget(x) >> 2 === t >> 2) : undefined); }; // 対象が倒れていたら別の敵
/** 決めた順番で打つ(打てなくなった手は飛ばす)。選択は CPU に任せる。最後にターンを終える */
export function runLine(g: GameState, line: Tok[], bot: (g: GameState) => number) {
  const turn = g.turn, live = () => g.winner === -1 && g.turn === turn, settle = () => { while (live() && g.pending) step(g, bot(g)); };
  for (const t of line) { if (!live()) return; const a = match(g, t); if (a === undefined) continue; step(g, a); settle(); }
  if (live()) step(g, pack(AK.EndTurn));
}
const toks = (g: GameState, a: number): Tok | null => { const p = g.players[g.active], t = aTarget(a) >= 8 ? -1 : aTarget(a); return aKind(a) === AK.Burst ? [KK, aIndex(a), t] : aKind(a) === AK.PlayCard ? [CARDS[p.hand[aIndex(a)].defId].key, p.hand[aIndex(a)].owner, t] : null; };
const sig = (g: GameState) => JSON.stringify([Array.from({ length: 8 }, (_, u) => [gu(g, u, U.Hp), gu(g, u, U.Madness), gu(g, u, U.Shield), gu(g, u, U.FateDefId), ...Array.from({ length: S.NUM }, (_, s) => gs(g, u, s as S))]), g.players.map((p) => [p.ap, p.hand.map((c) => `${c.defId}@${c.owner}:${c.costMod}`).sort(), p.skillHistory.slice(-3)])]);
export interface Cand { name: string; line: Tok[] | null } // null = 毎手 CPU に任せる
const show = (l: Tok[]) => l.map(([k, o, t]) => `${k === KK ? "解放" : CARDS[cardId(k)].name}${o >= 0 ? `(${o + 1})` : ""}${t >= 0 ? `→${t < 4 ? "自" : "相"}${(t % 4) + 1}` : ""}`).join("、");

const cmd = process.argv[2];
if (/human-opt/.test(process.argv[1])) {
if (cmd === "gen") {
  const out: Cand[][] = [], K = Number(opt("--k", "30")), ms = Number(opt("--ms", "150")), only = opt("--only", "");
  for (let i = 0; i < LIST.length; i++) {
    if (only && !only.split(",").includes(String(i))) { out.push([]); continue; }
    const s = LIST[i], base = scene(i), L: Cand[] = [{ name: "人の手", line: s.human }, { name: "CPU に任せる", line: null }, ...(s.extra ?? []).map(([name, line]) => ({ name, line }))];
    const freq = new Map<string, [Tok[], number]>();
    for (let k = 0; k < K; k++) { const g = determinize(base, SIDE, 777767777 + 7919 * k), bot = createCpu({ timeMs: ms, seed: k + 1 }), turn = g.turn, line: Tok[] = [];
      for (let q = 0; q < 40 && g.winner === -1 && g.turn === turn; q++) { const a = bot(g), t = toks(g, a); if (t) line.push(t); step(g, a); }
      const key = JSON.stringify(line), f = freq.get(key); if (f) f[1]++; else freq.set(key, [line, 1]); }
    for (const [line, n] of [...freq.values()].sort((a, b) => b[1] - a[1])) L.push({ name: `CPU の案(${n}回)`, line });
    const h = s.human; // 順番の入れ替えと、1枚残す形
    for (let a = 0; a < h.length; a++) { L.push({ name: "人の手から1枚残す", line: h.filter((_, x) => x !== a) }); for (let b = 0; b < h.length; b++) if (a !== b) { const r = h.slice(), [x] = r.splice(a, 1); r.splice(b, 0, x); L.push({ name: "人の手の順番を変える", line: r }); } }
    const seen = new Set<string>(), uniq: Cand[] = [];
    for (const c of L) { if (!c.line) { uniq.push(c); continue; } let k = ""; for (let w = 0; w < 3; w++) { const g = determinize(base, SIDE, 31337 + w), b = createCpu({ maxIters: 20, seed: 1 }), t0 = g.turn; let last = "";
        const copy = cloneGame(g); for (const t of c.line) { if (copy.winner !== -1 || copy.turn !== t0) break; const a = match(copy, t); if (a === undefined) continue; step(copy, a); while (copy.pending && copy.winner === -1) step(copy, b(copy)); } last = sig(copy); k += last; }
      if (seen.has(k)) continue; seen.add(k); uniq.push(c); }
    out.push(uniq); console.log(`${s.name}:候補 ${L.length} → 重なりを除いて ${uniq.length}`);
  }
  writeFileSync(opt("--out", "/tmp/cands.json"), JSON.stringify(out));
} else if (cmd === "eval") {
  const C = JSON.parse(readFileSync(opt("--cands", ""), "utf8")) as Cand[][], st = Number(opt("--start", "0")), n = Number(opt("--max", "7")), ms = Number(opt("--ms", "100")), oms = Number(opt("--oms", String(ms))), sd = Number(opt("--seed", "0")), bases = LIST.map((_, i) => scene(i));
  // --only 0,1,2:回すターンの番号 / --open 1:世界を作る時に、相手の見えていない札を本物のまま混ぜる(手札と山札の分かれ方だけ乱数。対戦中の CPU は今までどおり推測)
  const idx = opt("--only", LIST.map((_, i) => i).join(",")).split(",").map(Number), openDeck = opt("--open", "0") === "1";
  for (let p = st; p < st + n; p++) { const i = idx[p % idx.length], w = Math.floor(p / idx.length), world = determinize(bases[i], SIDE, 1000003 * (w + 1 + sd * 100000), { openDeck }), r: number[] = [];
    for (const c of C[i]) { const g = cloneGame(world), bots = [0, 1].map((x) => createCpu({ timeMs: x === SIDE ? ms : oms })); if (c.line) runLine(g, c.line, bots[SIDE]); for (let k = 0; g.winner === -1 && k < 3000; k++) step(g, bots[g.active](g)); r.push(g.winner === SIDE ? 1 : g.winner === 1 - SIDE ? 0 : 0.5); }
    appendFileSync(opt("--out", "/tmp/hopt.jsonl"), JSON.stringify({ i, w, r }) + "\n"); console.log(i, w, r.join(" ")); }
} else if (cmd === "judge") {
  const C = JSON.parse(readFileSync(opt("--cands", ""), "utf8")) as Cand[][], R = readFileSync(process.argv[3], "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { i: number; w: number; r: number[] }), top = Number(opt("--top", "0")), z = Number(opt("--z", "1.96")), next: Cand[][] = [];
  const keep = opt("--keep", "") ? JSON.parse(readFileSync(opt("--keep", ""), "utf8")) as Cand[][] : null; // 順位に関わらず次の段に残す候補(ターンごと)
  LIST.forEach((s, i) => { const q = R.filter((x) => x.i === i), n = q.length; if (!n) { next.push(C[i]); return; }
    const av = C[i].map((_, k) => q.reduce((t, x) => t + x.r[k], 0) / n), ord = av.map((_, k) => k).sort((a, b) => av[b] - av[a]);
    console.log(`\n## ${s.name} ${n}組・候補${C[i].length} 人の手 ${(100 * av[0]).toFixed(1)}%(${ord.indexOf(0) + 1}位)`);
    for (const k of ord.slice(0, Number(opt("--show", "8")))) { const d = av[k] - av[0], v = Math.sqrt(q.reduce((t, x) => t + (x.r[k] - x.r[0] - d) ** 2, 0) / n); console.log(`${(100 * av[k]).toFixed(1)}% 差${(100 * d).toFixed(1)} ±${(100 * z * v / Math.sqrt(n)).toFixed(1)} ${C[i][k].name}|${C[i][k].line ? show(C[i][k].line!) : ""}`); }
    if (top) { const t = [C[i][0], ...ord.filter((k) => k !== 0).slice(0, top).map((k) => C[i][k])], has = new Set(t.map((c) => JSON.stringify(c.line))); for (const c of keep?.[i] ?? []) if (!has.has(JSON.stringify(c.line))) t.push(c); next.push(t); } });
  if (opt("--next", "")) writeFileSync(opt("--next", ""), JSON.stringify(next));
}
}
