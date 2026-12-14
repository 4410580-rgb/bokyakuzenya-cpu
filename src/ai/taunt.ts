// 挑発の打ち方の重み(開発者 2026-12-14 17:15「挑発の打ち方は独自の重み付けにした方がいい」)。
// 小さな守護者のような軽い挑発のカードは、相手の単体・貫通の攻め(オルラの詩・サンガーの狂気解放など)が来る時まで手札に取っておく方が得。
// 決め打ちにせず、評価関数と Value の特徴量に「手札の挑発のカード×脅威」「付いている挑発×脅威」として入れ、重みで決める
import { gu, gs, alive, unitsOf, enemySide, CARDS, CHAR_LIST, U, S, type GameState, type Side, type TargetSpec } from "../engine/index.ts";

// 自分(または味方)に挑発を付けるカード。効果文の部分一致は「挑発を持つ敵を優先」(ヘロット)なども拾うので、key で明示する(Carbon B0 2026-12-14)
const TAUNT_KEYS = new Set(["アイギス/0", "オジール/0", "リリー/0", "アグリッパ/2", "ファイント/1", "サンガー/1", "ウインクル/2", "エリカ/2", "カストル/3", "銀嶺の覚悟", "35mmの魔法"]);
let tauntCards: Set<number> | null = null;
function tauntCardIds(): Set<number> {
  if (tauntCards) return tauntCards;
  tauntCards = new Set();
  for (let i = 1; i < CARDS.length; i++) if (TAUNT_KEYS.has(CARDS[i].key)) tauntCards.add(i);
  return tauntCards;
}
const single = (t: TargetSpec | ((...a: never[]) => TargetSpec)) => t === "enemy" || typeof t === "function";

const info = new Map<number, { burstSingle: boolean; singleSkills: number }>();
function charInfo(ci: number) {
  let r = info.get(ci);
  if (!r) {
    const ch = CHAR_LIST[ci];
    r = { burstSingle: single(ch.burst.target), singleSkills: ch.skills.filter((k) => CARDS.find((c) => c?.key === k)?.target === "enemy").length };
    info.set(ci, r);
  }
  return r;
}

/**
 * side が受ける、挑発で向きを変えられる攻め(Carbon B0:今の脅威と将来の脅威を分ける)。
 * now=次の相手のターンに来る物(狂気80以上の単体の狂気解放の数+単体のスキル×0.25)、future=相手の編成に残っている単体の攻め(狂気に関わらず)。
 * 味方が1体しか生きていない時は挑発に意味が無いので0。昏睡中の敵は数えない
 */
export function tauntThreat(g: GameState, side: Side): { now: number; future: number } {
  if (unitsOf(side).filter((u) => alive(g, u)).length <= 1) return { now: 0, future: 0 };
  let now = 0, future = 0;
  for (const u of unitsOf(enemySide(side))) {
    if (!alive(g, u) || gs(g, u, S.Coma) > 0) continue;
    const c = charInfo(g.charIds[u]);
    const sm = 0.25 * c.singleSkills;
    if (c.burstSingle && gu(g, u, U.Madness) >= 80) now += 1;
    now += sm;
    future += (c.burstSingle ? 1 : 0) + sm;
  }
  return { now, future };
}

/** [手札の挑発のカードの数(2まで)×将来の脅威, 付いている挑発×挑発役の固さ×今の脅威, 付いている挑発の数(0/1)]。重みは手で決めず学習に任せる */
export function tauntFeatures(g: GameState, side: Side): [number, number, number] {
  const { now, future } = tauntThreat(g, side);
  const ids = tauntCardIds();
  let hold = 0;
  for (const c of g.players[side].hand) if (ids.has(c.defId) && (c.owner < 0 || alive(g, c.owner))) hold++;
  let active = 0, any = 0;
  for (const u of unitsOf(side)) {
    if (alive(g, u) && gs(g, u, S.Taunt) > 0) { active = Math.max(active, Math.min(1, (gu(g, u, U.Hp) + gu(g, u, U.Shield)) / 60)); any = 1; }
  }
  return [Math.min(hold, 2) * future, active * now, any];
}
