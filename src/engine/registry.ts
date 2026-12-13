// カード・キャラの登録簿。defs/ の各ファイルが register する。defId は登録順の整数(0 は欠番)
import type { CardDef, CharDef } from "./types.ts";

export const CARDS: CardDef[] = [undefined as unknown as CardDef];
export const CARD_BY_KEY = new Map<string, CardDef>();
export const CHARS = new Map<string, CharDef>();
/** キャラのインデックス(GameState.charIds に入れる)。0 は欠番 */
export const CHAR_LIST: CharDef[] = [undefined as unknown as CharDef];
export const CHAR_INDEX = new Map<string, number>();

export function card(d: Omit<CardDef, "id">): CardDef {
  if (CARD_BY_KEY.has(d.key)) throw new Error(`カードの key が重複:${d.key}`);
  const full = { ...d, id: CARDS.length } as CardDef;
  CARDS.push(full);
  CARD_BY_KEY.set(d.key, full);
  return full;
}

export function char(d: CharDef): CharDef {
  if (CHARS.has(d.key)) throw new Error(`キャラの key が重複:${d.key}`);
  CHARS.set(d.key, d);
  CHAR_INDEX.set(d.key, CHAR_LIST.length);
  CHAR_LIST.push(d);
  return d;
}

export function cardId(key: string): number {
  const d = CARD_BY_KEY.get(key);
  if (!d) throw new Error(`カードがない:${key}`);
  return d.id;
}

/** キーオーダー全部(不平等な交換・発見の候補) */
export function keyOrderIds(): number[] {
  const r: number[] = [];
  for (let i = 1; i < CARDS.length; i++) if (CARDS[i].kind === "keyOrder" && !CARDS[i].derived) r.push(i);
  return r;
}

export function fateIds(): number[] {
  const r: number[] = [];
  for (let i = 1; i < CARDS.length; i++) if (CARDS[i].kind === "fate") r.push(i);
  return r;
}
