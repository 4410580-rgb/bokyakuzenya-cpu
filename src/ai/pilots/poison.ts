// 毒デッキ(POISON_DECK)の上級者の回し方(ユーザー 2026-12-14 04:16):
// ・マリガン:ニムフィーアのコスト4(毒の蔓延)と腐朽の贈り物以外を全部戻す
// ・腐朽の贈り物を装備 → 旅の荷物で腐朽の贈り物をコピー → 2体目に装備して、毒をまき散らす
// ・毒の蔓延は2ターン目から(後攻は後の先を使った1ターン目から)
// 開発者 04:41〜04:56 の追加:
// ・鉄板:環行・ラモンナの狂気解放(前のターンの最後のスキル2枚を消費0で拾う)で毒の蔓延・聖なる骨肉を拾う
//   → 毒の蔓延・聖なる骨肉はターンの最後に打つ。狂気解放は拾える時だけ使う
// ・吸う:環行・ラモンナへ(もう攻撃した後ならサルバドルかアイギス)
// ・旅の荷物:①腐朽の贈り物 ②死の分析 ③相手の強い運命の札 を写す
// ・マリガン:相手にマーフィー・ニムフィーアがいる時は現実模倣(環行・ラモンナ 2①)も残す
// 開発者 2026-12-14 17:13(ランク戦の録画のターン2 の手の理由):
// ・小さな守護者(アイギス 0・挑発・1枚引く)は行動力を使わないので、いつ打ってもよい=一番効く時まで取っておく。
//   効く時=相手のオルラの麻痺・毒の詩、サンガーの倦怠(狂気解放)を、アイギスに受けさせる時(終盤)。
//   取っておく損:環行・ラモンナの狂気解放の履歴が汚れる事がある(小さな守護者がスキルの履歴に入って、拾う2枚の枠を取る)→ 手札を見て決める
// ・「攻撃」を取っておく:味方のライフが減って、相手のヘロット 2・1(ライフ+シールドが最も高い敵)やオルラ 3 の当たり先が
//   環行・ラモンナに移りそうな時、次のターンに吸うを引いて付けてから「攻撃」を打てば15回復の得になる(未実装・セオリーとして残す)
// 開発者 2026-12-14 17:14(ターン6 の旅の荷物):札の無い相手に使うと幻視に変わり行動力も返る=幻視1枚をタダでもらう「実質1ドロー」。
//   腐朽の贈り物・死の分析を写すと、旅の荷物2+札の消費(合わせて3〜4)を払う。その行動力での攻め・守りの増し分より1ドローが大事な時は幻視に変える
//   (今は下の写す順のまま。1ドローを選ぶ条件は未実装・セオリーとして残す)
// それ以外の細かい手はビームサーチに任せる
import {
  legalActions, aKind, aIndex, aTarget, AK, pack, CARDS, CHAR_LIST, gu, su, alive, U, unitsOf, enemySide, cloneGame,
  histTurn, histUsed, histDef,
  type GameState, type Action, type Side,
} from "../../engine/index.ts";

const KEEP_LAST = new Set(["ニムフィーア/4", "サルバドル/2②"]);
const STRONG_ENEMY_FATES = new Set(["騎士の心", "落日", "不屈の意志", "薔薇の名において", "果てなき殺戮", "安息の口づけ"]);
const charKey = (g: GameState, u: number) => CHAR_LIST[g.charIds[u]].key;

/** 環行・ラモンナの狂気解放で今拾えるスキル(前のターン以前の履歴の新しい方から、まだ拾っていない2枚) */
function burstPick(g: GameState, side: Side): string[] {
  const h = g.players[side].skillHistory;
  const out: string[] = [];
  for (let i = h.length - 1; i >= 0 && out.length < 2; i--) {
    if (histTurn(h[i]) >= g.turn || histUsed(h[i]) & 1) continue;
    out.push(CARDS[histDef(h[i])].key);
  }
  return out;
}
import { beamMove, type BeamOpts } from "../beam.ts";

const keyOf = (g: GameState, a: Action) => CARDS[g.players[g.active].hand[aIndex(a)].defId].key;

export function poisonPilotMove(g: GameState, opts: BeamOpts = {}): Action {
  const side = g.active as Side;
  const p = g.players[side];
  if (g.phase === 1) {
    let m = 0;
    const foes = unitsOf(enemySide(side)).map((u) => charKey(g, u));
    const keepMimic = foes.includes("マーフィー") || foes.includes("ニムフィーア");
    p.hand.slice(0, 5).forEach((c, i) => {
      const k = CARDS[c.defId].key;
      if (k !== "ニムフィーア/4" && k !== "腐朽の贈り物" && !(keepMimic && k === "環行・ラモンナ/2①")) m |= 1 << i;
    });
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
  // 吸う:環行・ラモンナへ。もう攻撃した後(このターンに攻撃を打った)ならサルバドルかアイギスへ。付いている札は上書きしない
  const sip = acts.filter((a) => keyOf(g, a) === "吸う" && alive(g, aTarget(a)) && (aTarget(a) >> 2) === side && !gu(g, aTarget(a), U.FateDefId));
  if (sip.length) {
    const order = p.attacksPlayed > 0 ? ["サルバドル", "アイギス", "環行・ラモンナ"] : ["環行・ラモンナ", "サルバドル", "アイギス"];
    for (const k of order) { const a = sip.find((x) => charKey(g, aTarget(x)) === k); if (a !== undefined) return a; }
  }
  // 旅の荷物:①腐朽の贈り物 ②相手の強い運命の札 ③死の分析 を写す
  const bagOn = (ok: (u: number) => boolean) => find("旅の荷物", (a) => alive(g, aTarget(a)) && ok(aTarget(a)));
  const fateKey = (u: number) => CARDS[gu(g, u, U.FateDefId)]?.key;
  const bag = bagOn(hasDecay) ?? bagOn((u) => (u >> 2) !== side && STRONG_ENEMY_FATES.has(fateKey(u))) ?? bagOn((u) => fateKey(u) === "死の分析");
  if (bag !== undefined) return bag;
  // 狂気解放:環行・ラモンナは毒の蔓延・聖なる骨肉を拾える時だけ(拾えない時は狂気を99と見なしてビームに選ばせる)
  const ramonna = mine.find((u) => charKey(g, u) === "環行・ラモンナ");
  let view = g;
  if (ramonna !== undefined && gu(g, ramonna, U.Madness) >= 100 && !burstPick(g, side).some((k) => KEEP_LAST.has(k))) {
    view = cloneGame(g);
    su(view, ramonna, U.Madness, 99);
  }
  // 小さな守護者は、次の相手のターンにオルラの詩・サンガーの狂気解放が来そうな時まで取っておく(手札が上限で引けない時も使わない)
  const foes = unitsOf(enemySide(side)).filter((u) => alive(g, u));
  const threat = foes.some((u) => (charKey(g, u) === "サンガー" && gu(g, u, U.Madness) >= 80) || charKey(g, u) === "オルラ");
  const aegisAlive = mine.some((u) => charKey(g, u) === "アイギス");
  if (!(threat && aegisAlive) && p.hand.some((c) => CARDS[c.defId].key === "アイギス/0")) {
    if (view === g) view = cloneGame(g);
    for (const c of view.players[side].hand) if (CARDS[c.defId].key === "アイギス/0") c.costMod += 99;
  }
  // 毒の蔓延・聖なる骨肉はターンの最後のスキルにする:ビームが終わろうとした時に打つ
  const a = beamMove(view, opts);
  if (aKind(a) === AK.EndTurn) {
    const last = acts.find((x) => KEEP_LAST.has(keyOf(g, x)));
    if (last !== undefined) return last;
  }
  if (aKind(a) === AK.PlayCard && KEEP_LAST.has(keyOf(g, a))) {
    // ビームが途中で打とうとしたら、他にやる事が無いかもう一度(その2枚を除いて)見る
    const v2 = cloneGame(view);
    const ph = v2.players[side].hand;
    for (const c of ph) if (KEEP_LAST.has(CARDS[c.defId].key)) c.costMod += 99;
    const b = beamMove(v2, opts);
    if (aKind(b) !== AK.EndTurn) return b;
  }
  return a;
}
