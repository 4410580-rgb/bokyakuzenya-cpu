// seed 付き乱数(xorshift32)。状態は number 1つで state に入れて clone できる
export function nextU32(s: number): number {
  s ^= s << 13; s >>>= 0;
  s ^= s >>> 17;
  s ^= s << 5; s >>>= 0;
  return s === 0 ? 0x9e3779b9 : s;
}

/** 0 以上 n 未満の整数を返し、新しい乱数状態を書き込む */
export function randInt(rng: { s: number }, n: number): number {
  rng.s = nextU32(rng.s);
  return rng.s % n;
}
