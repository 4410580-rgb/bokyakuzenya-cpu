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

/**
 * 対人戦の環境デッキ(開発者 2026-12-14 20:49。対人戦のコミュニティの「殿堂入り編成」の画像から)。
 * 説明文の全文(対人戦の上位の人の物)は claude.ai の Project「忘却前夜:対人戦最強cpu」の claude/環境デッキ.md(他の人の文なので、公開のこのリポジトリには要約だけ置く)。
 * 並びは前列から。自己対戦の編成・CPU の比べる時の固定の編成・デッキ探索の出発点に使う。開発者は シャッフルハムリン 以外の回し方が分かる
 * - ヘロリッツ/薔薇ヘロ:先攻4ターン目・後攻3ターン目に全員の狂気解放を合わせて一気に倒す(純白の出会いでウインクルの量子触媒と「攻撃」を引いて狂気を溜める)
 * - ハシュバドル:サルバドルとユウハシュの耐久と火力。アイギス・クレメンタインで妨害、ユウハシュの解放と咆哮する血と砂の出血
 * - 詩の結びダフォ/ダフォ環ラモ:ダフォダイルの千面重畳を育てて1体ずつ倒す(ダフォ環ラモは環行・ラモンナが千面重畳を引き継ぐ)
 * - ニム環ラモ:毒の蔓延を環行・ラモンナの解放と時を遡る時計で使い回す(デバフ解除の無い相手に強い)
 * - 殺戮オジール:オジールの前線戦術と全員の「攻撃」で早くキーマンを落とす。果てなき殺戮でリソースが続く
 * - 寵愛ロータン:パンディアで解放を止めつつロータンでキーマンを落とす。アイギスの挑発で蓄力を守る
 * - シャッフルハムリン:ドローとシャッフルで長いターンを作る(最適な動きは開発者にも未確定)
 */
export const META_DECKS: Record<string, Team> = {
  ヘロリッツ: { chars: ["ウインクル", "リッツ", "ミリアム", "ヘロット"], keyOrders: ["純白の出会い", "湖畔の回想"], fates: ["汚泥の中の童話", "信仰の力", "記憶螺旋", "幸運の時"] },
  薔薇ヘロ: { chars: ["ウインクル", "ラモンナ", "ドール", "ヘロット"], keyOrders: ["純白の出会い", "湖畔の回想"], fates: ["薔薇の名において", "記憶螺旋", "信仰の力", "幸運の時"] },
  ハシュバドル: { chars: ["アイギス", "クレメンタイン", "サルバドル", "ユウハシュ"], keyOrders: ["回帰の扉を越え", "咆哮する血と砂"], fates: ["貴族の杖", "永劫の演奏", "ギャンブルの知恵", "死の分析"] },
  詩の結びダフォ: { chars: ["サンガー", "ラモンナ", "ドール", "ダフォダイル"], keyOrders: ["純白の出会い", "銀嶺の覚悟"], fates: ["詩の結び", "昔日の花と詩", "パートナーの特訓", "幸運の時"] },
  ダフォ環ラモ: { chars: ["サンガー", "環行・ラモンナ", "ドール", "ダフォダイル"], keyOrders: ["純白の出会い", "灰霧の正体"], fates: ["真理の門", "旅の荷物", "羊飼いの杖", "時を遡る時計"] },
  ニム環ラモ: { chars: ["サンガー", "環行・ラモンナ", "ニムフィーア", "サルバドル"], keyOrders: ["回帰の扉を越え", "小さな願い"], fates: ["導きの帆", "旅の荷物", "腐朽の贈り物", "時を遡る時計"] },
  殺戮オジール: { chars: ["血ノ鎖・ヘロット", "ラモンナ", "溶壊・ドール", "オジール"], keyOrders: ["霧の彼方より", "真夏の夢"], fates: ["百万の寵愛の眼", "臨界点", "果てなき殺戮", "疼痛の鰭"] },
  寵愛ロータン: { chars: ["アイギス", "パンディア", "ドール", "ロータン"], keyOrders: ["不朽の葬儀", "真夏の夢"], fates: ["寵愛", "旅の荷物", "桜花の幻想", "海の夢"] },
  シャッフルハムリン: { chars: ["アイギス", "ユウハシュ", "カーシア", "ハムリン"], keyOrders: ["特別治療", "純白の出会い"], fates: ["マジックショー", "湧出", "幸運の時", "縛られた歌"] },
};

/**
 * 環境デッキを少し崩した物(実戦の改造の代わり。2026-12-14 23:3x C):半分はそのまま、残りはキーオーダーか運命の札を1枚だけランダムな札に替える。
 * 編成読み(belief の archetype)が環境デッキそのものに過学習していないかを見る・自己対戦 v6 で使う
 */
export function varyTeam(t: Team, seed: number): Team {
  const r = randomTeam(seed);
  let s = seed >>> 0 || 1;
  const u = () => { s = nextU32(s); return s / 4294967296; };
  const o: Team = { chars: t.chars.slice(), keyOrders: t.keyOrders.slice(), fates: t.fates.slice() };
  if (u() < 0.5) return o;
  if (u() < 1 / 3) { const k = r.keyOrders.find((x) => !o.keyOrders.includes(x)); if (k) o.keyOrders[Math.floor(u() * 2)] = k; }
  else { const f = r.fates.find((x) => !o.fates.includes(x)); if (f) o.fates[Math.floor(u() * 4)] = f; }
  return o;
}
