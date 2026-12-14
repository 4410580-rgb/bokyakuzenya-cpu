// 挑発の打ち方の重み(開発者 2026-12-14 17:15「挑発の打ち方は独自の重み付けにした方がいい」)。
// 小さな守護者のような軽い挑発のカードは、相手の単体・貫通の攻め(オルラの詩・サンガーの狂気解放など)が来る時まで手札に取っておく方が得。
// 決め打ちにせず、評価関数と Value の特徴量に「手札の挑発のカード×脅威」「付いている挑発×脅威」として入れ、重みで決める
import { gu, gs, alive, unitsOf, enemySide, CARDS, CHAR_LIST, U, S, type GameState, type Side, type TargetSpec } from "../engine/index.ts";

let tauntCards: Set<number> | null = null;
/** 自分に挑発を付けるカード(効果文に「挑発」があり、相手に付ける物ではない) */
function tauntCardIds(): Set<number> {
  if (tauntCards) return tauntCards;
  tauntCards = new Set();
  for (let i = 1; i < CARDS.length; i++) {
    const t = CARDS[i].text ?? "";
    if (t.includes("挑発") && !t.includes("相手に挑発") && !t.includes("敵に挑発")) tauntCards.add(i);
  }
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

/** side が次の相手のターンに受ける、挑発で向きを変えられる攻め:[big=単体の狂気解放が撃てる敵の数, small=単体のスキルの数×0.25] */
export function tauntThreat(g: GameState, side: Side): [number, number] {
  let big = 0, small = 0;
  for (const u of unitsOf(enemySide(side))) {
    if (!alive(g, u)) continue;
    const c = charInfo(g.charIds[u]);
    if (c.burstSingle && gu(g, u, U.Madness) >= 80) big += 1;
    small += 0.25 * c.singleSkills;
  }
  return [big, small];
}

/** [手札の挑発のカードの数(2まで), 付いている挑発×挑発役の固さ×big, 同×small]。取っておく値打ちと、今付けておく値打ちを別の重みで比べる */
export function tauntFeatures(g: GameState, side: Side): [number, number, number] {
  const [big, small] = tauntThreat(g, side);
  const ids = tauntCardIds();
  let hold = 0;
  for (const c of g.players[side].hand) if (ids.has(c.defId) && (c.owner < 0 || alive(g, c.owner))) hold++;
  let active = 0;
  for (const u of unitsOf(side)) {
    if (alive(g, u) && gs(g, u, S.Taunt) > 0) active = Math.min(1, (gu(g, u, U.Hp) + gu(g, u, U.Shield)) / 60);
  }
  return [Math.min(hold, 2), active * big, active * small];
}
