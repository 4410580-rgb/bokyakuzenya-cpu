// 状態の表。直す時はここの1行だけ。
// ユーザー確認(2026-12-14 03:16〜):特効・一時的な特効・特効減少・カウントダウン・一期一会・成長は解除不可。
// 罪の印・行動力の前借りはデバフだがデバフ解除で消えない。バリアはバフ解除で消える。羽の種は解除できる。
// カード阻害・狂気封印はデバフで解除できる。死亡→復活したキャラは状態が全部リセットされる。
// 消える時は全部「持ち主(付けられた側)から見た」時点(ユーザー 03:2x):鈍化・重傷・虚無・認知錯乱・カード阻害・狂気封印は持ち主のターン終了、
// 挑発・軟化・堅固・弱点は持ち主の次のターン開始、出血は持ち主のターン終了に発動。昏睡は麻痺と同じく1回目で昏睡・2回目で耐性(無効+2倍)・3回目でまた昏睡
// 相手のターンに付けられた物も、持ち主のターンの終わりで消える(v2 C3② 11:46〜11:47:虚無・麻痺・倦怠・鈍化・狂気封印・纏着・重傷。虚無などは仮)
import { S } from "../types.ts";

export const enum Kind {
  Buff = 1,
  Debuff = 2,
  Other = 3, // 環境・内部
}

export const enum Expire {
  Never = 0,
  OwnTurnEnd = 1, // 持ち主(付与された側)のターン終了時
  OwnTurnStart = 2, // 持ち主の次のターン開始時
}

export interface StatusMeta {
  kind: Kind;
  removable: boolean;
  expire: Expire;
  max: number; // 0 = 上限なし
  opposite?: S; // 付与時に相殺する相手
}

const T: StatusMeta[] = [];
function def(id: S, m: StatusMeta) {
  T[id] = m;
}

def(S.Taunt, { kind: Kind.Buff, removable: true, expire: Expire.OwnTurnStart, max: 1 }); // 持ち主の次のターン開始で消える(実機 2026-12-14)
def(S.Charge, { kind: Kind.Buff, removable: true, expire: Expire.Never, max: 5 });
def(S.Vulnerable, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnStart, max: 1, opposite: S.Sturdy });
def(S.Sturdy, { kind: Kind.Buff, removable: true, expire: Expire.OwnTurnStart, max: 1, opposite: S.Vulnerable });
def(S.Empower, { kind: Kind.Buff, removable: true, expire: Expire.OwnTurnEnd, max: 1, opposite: S.Weaken });
def(S.Weaken, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnEnd, max: 1, opposite: S.Empower });
def(S.WeakPoint, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnStart, max: 1 }); // 被ダメージでも消える
def(S.SpecialEff, { kind: Kind.Buff, removable: false, expire: Expire.Never, max: 0 });
def(S.TempSpecialEff, { kind: Kind.Buff, removable: false, expire: Expire.OwnTurnEnd, max: 0 });
def(S.SpecialEffDown, { kind: Kind.Debuff, removable: false, expire: Expire.Never, max: 0 });
def(S.Strength, { kind: Kind.Buff, removable: false, expire: Expire.Never, max: 0 });
def(S.Barrier, { kind: Kind.Buff, removable: true, expire: Expire.Never, max: 3 });
def(S.Counter, { kind: Kind.Buff, removable: true, expire: Expire.OwnTurnStart, max: 0 });
def(S.Paralyze, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnEnd, max: 1 }); // 持ち主のターン終了時(v2 C3② 仮)
def(S.FullParalyze, { kind: Kind.Debuff, removable: false, expire: Expire.Never, max: 2 });
def(S.Entangle, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnEnd, max: 1 }); // 持ち主のターン終了時(自分に付けたら付けたターンの終わり。実機 2026-12-14)
def(S.Poison, { kind: Kind.Debuff, removable: true, expire: Expire.Never, max: 0 });
def(S.Bleed, { kind: Kind.Debuff, removable: true, expire: Expire.Never, max: 0 }); // 持ち主のターン終了で発動して消える
def(S.Coma, { kind: Kind.Debuff, removable: true, // デバフ解除で消える(開発者 2026-12-14 12:27。昏睡耐性は消えない)
   expire: Expire.OwnTurnEnd, max: 1 }); // 持ち主のターン終了時(実機 2026-12-14:自分のターンに付けばその終わり、相手のターンなら次の自分のターンの終わり)
def(S.ComaResist, { kind: Kind.Other, removable: false, expire: Expire.Never, max: 1 });
def(S.Slow, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnEnd, max: 3 });
def(S.Grief, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnEnd, max: 1 });
def(S.Void, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnEnd, max: 1 }); // 持ち主のターン終了時(自分に付けたら付けたターンの終わり。実機 09:18・v2 C3② 仮)
def(S.Countdown, { kind: Kind.Buff, removable: false, expire: Expire.Never, max: 3 });
def(S.BlissfulSleep, { kind: Kind.Debuff, removable: false, expire: Expire.Never, max: 3 });
def(S.SinMark, { kind: Kind.Debuff, removable: false, expire: Expire.Never, max: 0 });
def(S.OnceInLifetime, { kind: Kind.Buff, removable: false, expire: Expire.OwnTurnEnd, max: 99 }); // 点数=特効の点数(付いた時の値で固定)。持ち主のターン終了で消える(お試し戦闘 16:40 の画像:ターン終了で印が消え、カードの表示が 11→10。開発者 17:03「はず」)
def(S.Growth, { kind: Kind.Buff, removable: false, expire: Expire.Never, max: 0 });
def(S.FeatherSeed, { kind: Kind.Buff, removable: true, expire: Expire.Never, max: 0 });
def(S.Confusion, { kind: Kind.Debuff, removable: false, expire: Expire.OwnTurnEnd, max: 1 });
def(S.CardInhibit, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnEnd, max: 0 });
def(S.MadnessSeal, { kind: Kind.Debuff, removable: true, expire: Expire.OwnTurnEnd, max: 0 }); // 狂気解放の後に発動しても消えない。持ち主のターン終了で消す(ユーザー)
def(S.DeathMatch, { kind: Kind.Other, removable: false, expire: Expire.Never, max: 2 });
def(S.ApBorrow, { kind: Kind.Debuff, removable: false, expire: Expire.Never, max: 0 });

const INTERNAL_END: S[] = [
  S.ParalyzedThisTurn,
  S.FateDisabledThisTurn,
  S.RotanBuff,
  S.KaexSkillLeft,
  S.TaisBloodGuide,
  S.MirrorNextAtk,
  S.CruelBowDiscard,
];
const INTERNAL_START: S[] = [S.LilyPainMadness, S.FaintGravity];
for (let i = 0; i < S.NUM; i++) {
  if (!T[i]) {
    const e = INTERNAL_END.includes(i) ? Expire.OwnTurnEnd : INTERNAL_START.includes(i) ? Expire.OwnTurnStart : Expire.Never;
    T[i] = { kind: Kind.Other, removable: false, expire: e, max: 0 };
  }
}

export const STATUS: readonly StatusMeta[] = T;
export const EXPIRE_AT_END: number[] = [];
export const EXPIRE_AT_START: number[] = [];
export const REMOVABLE_BUFFS: number[] = [];
export const REMOVABLE_DEBUFFS: number[] = [];
for (let i = 0; i < S.NUM; i++) {
  const m = T[i];
  if (m.expire === Expire.OwnTurnEnd) EXPIRE_AT_END.push(i);
  if (m.expire === Expire.OwnTurnStart) EXPIRE_AT_START.push(i);
  if (m.removable && m.kind === Kind.Buff) REMOVABLE_BUFFS.push(i);
  if (m.removable && m.kind === Kind.Debuff) REMOVABLE_DEBUFFS.push(i);
}
