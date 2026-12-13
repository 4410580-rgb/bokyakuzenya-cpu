// 毒デッキ(POISON_DECK)の上級者の回し方(ユーザー 2026-12-14 04:16):
// ・マリガン:ニムフィーアのコスト4(毒の蔓延)と腐朽の贈り物以外を全部戻す
// ・腐朽の贈り物を装備 → 旅の荷物で腐朽の贈り物をコピー → 2体目に装備して、毒をまき散らす
// ・毒の蔓延は2ターン目から(後攻は後の先を使った1ターン目から)
// それ以外の細かい手はビームサーチに任せる
import {
  legalActions, aKind, aIndex, aTarget, AK, pack, CARDS, gu, alive, U, unitsOf,
  type GameState, type Action, type Side,
} from "../../engine/index.ts";
import { beamMove, type BeamOpts } from "../beam.ts";

const keyOf = (g: GameState, a: Action) => CARDS[g.players[g.active].hand[aIndex(a)].defId].key;

export function poisonPilotMove(g: GameState, opts: BeamOpts = {}): Action {
  const side = g.active as Side;
  const p = g.players[side];
  if (g.phase === 1) {
    let m = 0;
    p.hand.slice(0, 5).forEach((c, i) => { const k = CARDS[c.defId].key; if (k !== "ニムフィーア/4" && k !== "腐朽の贈り物") m |= 1 << i; });
    return pack(AK.Mulligan, m);
  }
  if (g.pending) return beamMove(g, opts);
  const acts = legalActions(g).filter((a) => aKind(a) === AK.PlayCard);
  const find = (key: string, ok: (a: Action) => boolean = () => true) => acts.find((a) => keyOf(g, a) === key && ok(a));
  const hasDecay = (u: number) => CARDS[gu(g, u, U.FateDefId)]?.key === "腐朽の贈り物";
  const mine = unitsOf(side).filter((u) => alive(g, u));
  // 後の先は最優先(行動力と手札が増える)
  const atk = find("後の先");
  if (atk !== undefined) return atk;
  // 腐朽の贈り物:まだ付けていない生きている味方へ(後ろの方から。前列は倒れやすい)
  const decay = find("腐朽の贈り物", (a) => alive(g, aTarget(a)) && !hasDecay(aTarget(a)) && !gu(g, aTarget(a), U.FateDefId));
  const decayAny = decay ?? find("腐朽の贈り物", (a) => alive(g, aTarget(a)) && !hasDecay(aTarget(a)));
  if (decayAny !== undefined) {
    const cands = acts.filter((a) => keyOf(g, a) === "腐朽の贈り物" && alive(g, aTarget(a)) && !hasDecay(aTarget(a)));
    cands.sort((x, y) => (aTarget(y) & 3) - (aTarget(x) & 3));
    return cands[0];
  }
  // 旅の荷物:腐朽の贈り物を付けた味方に使ってコピーを作る
  if (mine.some(hasDecay)) {
    const bag = find("旅の荷物", (a) => hasDecay(aTarget(a)));
    if (bag !== undefined) return bag;
  }
  // 毒の蔓延(使える時はいつでも。行動力の都合で2ターン目から/後の先の後)
  const spread = find("ニムフィーア/4");
  if (spread !== undefined) return spread;
  return beamMove(g, opts);
}
