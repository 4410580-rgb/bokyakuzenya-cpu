import type { Team } from "../engine/index.ts";

/** Phase 1 の試作セットで組める編成(同じ属性は1体まで) */
export const PROTO_TEAMS: Team[] = [
  { chars: ["アルバ", "ロータン", "環行・ラモンナ", "シレスト"], keyOrders: ["儚き永遠", "新世界に捧ぐ"], fates: ["落日", "極夜と暁", "活性", "青石の玉座"] },
  { chars: ["ワンダ", "サルバドル", "ジェンキン", "溶壊・ドール"], keyOrders: ["鼠の知恵", "不平等な交換"], fates: ["安息の口づけ", "導きの帆", "埋もれた痛み", "魂の誕生"] },
  { chars: ["アルバ", "サルバドル", "タヴィ", "オレッタ"], keyOrders: ["巨人の覇道", "儚き永遠"], fates: ["落日", "活性", "導きの帆", "安息の口づけ"] },
  { chars: ["ワンダ", "ロータン", "ジェンキン", "シレスト"], keyOrders: ["新世界に捧ぐ", "不平等な交換"], fates: ["極夜と暁", "埋もれた痛み", "青石の玉座", "魂の誕生"] },
];

import { CHAR_LIST, keyOrderIds, fateIds, CARDS } from "../engine/index.ts";
import { nextU32 } from "../engine/rng.ts";

/** 登録済みの全キャラ・札から、ルールどおりの編成をランダムに作る(属性は4つ・同じ属性は1体) */
export function randomTeam(seed: number): Team {
  let s = seed >>> 0 || 1;
  const r = (n: number) => { s = nextU32(s); return s % n; };
  const byAttr = new Map<string, string[]>();
  for (let i = 1; i < CHAR_LIST.length; i++) { const c = CHAR_LIST[i]; (byAttr.get(c.attr) ?? byAttr.set(c.attr, []).get(c.attr)!).push(c.key); }
  const attrs = [...byAttr.keys()];
  while (attrs.length > 4) attrs.splice(r(attrs.length), 1);
  const chars = attrs.map((a) => { const l = byAttr.get(a)!; return l[r(l.length)]; });
  for (let i = chars.length - 1; i > 0; i--) { const j = r(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  const pick = (ids: number[], n: number) => { const a = ids.slice(), o: string[] = []; while (o.length < n && a.length) o.push(CARDS[a.splice(r(a.length), 1)[0]].key); return o; };
  const kos = keyOrderIds().filter((id) => !CARDS[id].derived);
  // 箱の中の童心はゲーム側の処理が定まらない(開発者 2026-12-14 10:17)ので CPU の編成に入れない
  const fs = fateIds().filter((id) => CARDS[id].key !== "箱の中の童心");
  return { chars, keyOrders: pick(kos, 2), fates: pick(fs, 4) };
}

/** ユーザーから受け取った強いデッキ(2026-12-14 04:16)。並びは前列から */
export const POISON_DECK: Team = {
  chars: ["アイギス", "ニムフィーア", "環行・ラモンナ", "サルバドル"],
  keyOrders: ["回帰の扉を越え", "小さな願い"],
  fates: ["腐朽の贈り物", "吸う", "旅の荷物", "死の分析"],
};

import { CHAR_TIER, FATE_TIER, KEY_ORDER_TIER, TIER_WEIGHT, UNKNOWN_TIER_WEIGHT, type Tier } from "../ai/tiers.ts";

/**
 * 対人戦のティア表の重みで選んだ編成(自己対戦の「筋の良い編成」の代わり。Carbon B0:完全ランダムはシナジーが薄い)。
 * ルールは randomTeam と同じ(属性は4つ・同じ属性は1体・キーオーダー2・運命の札4)。強い物ほど選ばれやすいが、決め打ちではない
 */
export function tierTeam(seed: number): Team {
  let s = seed >>> 0 || 1;
  const u = () => { s = nextU32(s); return (s >>> 0) / 4294967296; };
  const w = (t: Tier | undefined) => (t ? TIER_WEIGHT[t] : UNKNOWN_TIER_WEIGHT);
  const pickW = (items: string[], weight: (k: string) => number, n: number) => {
    const a = items.slice(), o: string[] = [];
    while (o.length < n && a.length) {
      const tot = a.reduce((x, k) => x + weight(k), 0);
      let x = u() * tot, i = 0;
      for (; i < a.length - 1; i++) { x -= weight(a[i]); if (x < 0) break; }
      o.push(a.splice(i, 1)[0]);
    }
    return o;
  };
  const byAttr = new Map<string, string[]>();
  for (let i = 1; i < CHAR_LIST.length; i++) { const c = CHAR_LIST[i]; (byAttr.get(c.attr) ?? byAttr.set(c.attr, []).get(c.attr)!).push(c.key); }
  const attrs = [...byAttr.keys()];
  while (attrs.length > 4) attrs.splice(Math.floor(u() * attrs.length), 1);
  const chars = attrs.map((a) => pickW(byAttr.get(a)!, (k) => w(CHAR_TIER[k]), 1)[0]);
  for (let i = chars.length - 1; i > 0; i--) { const j = Math.floor(u() * (i + 1)); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  const kos = keyOrderIds().filter((id) => !CARDS[id].derived).map((id) => CARDS[id].key);
  const fs = fateIds().filter((id) => CARDS[id].key !== "箱の中の童心").map((id) => CARDS[id].key);
  return { chars, keyOrders: pickW(kos, (k) => w(KEY_ORDER_TIER[k]), 2), fates: pickW(fs, (k) => w(FATE_TIER[k]), 4) };
}
