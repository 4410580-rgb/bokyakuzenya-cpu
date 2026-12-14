// engine の型。設計:Neon E0 2往復目(2026-12-14)。state はフラット(TypedArray+数値だけのオブジェクト)

export type Side = 0 | 1;
/** 覚醒体の index。0..3 = Side0 の slot0..3、4..7 = Side1 の slot0..3 */
export type UnitIdx = number;

export const enum U {
  Alive = 0,
  Hp,
  MaxHp,
  InitMaxHp,
  Shield,
  Madness,
  PrevTurnHp,
  PrevTurnShield,
  CurTurnHp,
  CurTurnShield,
  FateDefId, // 0 = 未装備
  FateCounter,
  FateTurnUsed,
  FateRegistered, // 装備中の札がデッキに登録した札か(一発の銃声で飛ばされた時だけ次の山札に戻る)
  STRIDE,
}

/** 覚醒体の状態。表は rules/statusTable.ts */
export const enum S {
  Taunt = 0,
  Charge,
  Vulnerable, // 軟化
  Sturdy, // 堅固
  Empower, // 強化
  Weaken, // 倦怠
  WeakPoint, // 弱点
  SpecialEff, // 特効
  TempSpecialEff, // 一時的な特効
  SpecialEffDown, // 特効減少
  Strength, // 力
  Barrier,
  Counter, // 反撃
  Paralyze,
  FullParalyze,
  Entangle, // 纏着
  Poison,
  Bleed,
  Coma,
  ComaResist,
  Slow, // 鈍化
  Grief, // 重傷
  Void, // 虚無
  Countdown,
  BlissfulSleep, // 極上の睡眠
  SinMark, // 罪の印
  OnceInLifetime, // 一期一会
  Growth, // 成長(%)
  FeatherSeed, // 羽の種
  Confusion, // 認知錯乱
  CardInhibit, // カード阻害
  MadnessSeal, // 狂気封印
  DeathMatch, // 死闘
  ApBorrow, // 行動力の前借り
  // ここから内部フラグ(解除の対象外)
  ParalyzedThisTurn,
  FateDisabledThisTurn,
  RotanBuff, // 0:なし 1:付与中・攻撃未使用 2:攻撃使用済み
  LilyPainMadness,
  FaintGravity,
  KaexSkillLeft,
  TaisBloodGuide,
  OrlaEmpowered,
  SayaNextCostMinus2,
  PrivateRestNext2x,
  MirrorNextAtk,
  CruelBowDiscard,
  Spare1,
  NUM, // = 47
}

export const enum CardFlag {
  None = 0,
  Phantom = 1 << 0, // 幻影
  VoidCard = 1 << 1, // 虚無が付いたカード
  Retain = 1 << 2, // 保有
  KnownToEnemy = 1 << 3, // 相手に見えているカード(効果で手札に入った・手札に戻った)。山札から引いたカードには付かない
  Registered = 1 << 4, // デッキに登録したキーオーダー・運命の札(戦闘開始時の山札の物と、一発の銃声で飛ばされて戻った物)
}

export interface CardInst {
  uid: number;
  defId: number;
  origDefId: number;
  owner: number; // 0..7 = 覚醒体、-1 = 人(キーオーダー・運命の札・幻視など)
  costMod: number; // 準備・効果による増減(鈍化は含めない)
  phantomDisc: number; // 幻影の「次の使用だけ」の割引
  usesLeft: number; // 0 = 使い切り、1..N = 残り回数
  flags: number;
  buriedPain: number;
  buriedPainSide: number;
  powerPctMod: number; // 青石の玉座など
  bonusDmg: number; // 連鎖する剣技など
  usedChoices: number; // 使った選択肢のビット(春の詩集の献詩:1度選んだ物は2度と選べない)
}

export const enum DelayedKind {
  Heal = 0, // 遅延治癒
  Madness = 1, // 遅延狂気
  Other = 2,
}

export interface DelayedEffect {
  side: Side; // どちらのターンで発火するか
  timing: 0 | 1 | 2; // 0 = ターン開始(5枚ドローの後)、1 = ターン終了、2 = ターン開始の運命の札の効果の後(レーア 2① のデバフ解除)
  turnsLeft: number;
  kind: DelayedKind;
  sourceUnit: number;
  targetUnit: number; // -1 = 全体・人
  effectId: number; // defs/delayed.ts の id
  value: number;
}

export interface PlayerState {
  ap: number;
  apMax: number;
  hand: CardInst[];
  deck: CardInst[];
  returnPool: CardInst[];
  cardsPlayed: number;
  skillsPlayed: number;
  attacksPlayed: number;
  apSpentThisTurn: number;
  lastSkillDefId: number;
  lastSkillOwner: number; // 最後にスキルを出した味方(灰霧の正体の持ち主)
  skillHistory: number[]; // (ターン<<18)|(回収済み印<<16)|defId
  enemyLastSkillDefId: number; // 相手が最後に出したスキル(星の擬態)
  thousandFoldBonus: number; // 千面重畳の +4 の累積
  boxChildBonus: number; // 箱の中の童心の +10 の累積
  enemySkillsThisTurn: number; // このターンに相手が使ったスキルの数(洞察)
  enemyKeyOrdersThisTurn: number; // このターンに相手が使ったキーオーダーの数(無声の宴)
  revealed: number[]; // 使って相手に見せたキーオーダー・運命の札の defId(決定化で重複を除く)
  registered: number[]; // デッキに登録したキーオーダー・運命の札の defId(捨てた後に次の山札へ戻るのはこれだけ。開発者 2026-12-14)
  turnsTaken: number; // このプレイヤーが始めたターンの数
}

export type PendingKind = "pickAddToHand" | "pickKeyOrder" | "pickFromDeck3" | "pickCopyToDeck";

export interface PendingChoice {
  kind: PendingKind;
  side: Side;
  sourceUnit: number;
  options: number[]; // defId
  costZero: boolean;
  deckCards?: CardInst[]; // pickFromDeck3:山札から一時的に抜いた実カード(残りは山札のランダムな位置へ)
  costMod?: number; // pickCopyToDeck:コピーの消費の増減(唯一の種子 -1)
  copies?: number; // pickCopyToDeck:コピーの枚数(唯一の種子 2)
}

export interface GameState {
  turn: number; // 通算のターン数(1始まり)
  round: number; // 先攻のターンが始まるたびに+1
  active: Side;
  firstSide: Side;
  winner: -1 | 0 | 1 | 2; // 2 = 引き分け(安全弁)
  phase: 0 | 1; // 1 = マリガン中(active の側が選ぶ)
  seq: number;
  rng: number;
  charIds: Int16Array; // 8
  u: Int16Array; // 8 * U.STRIDE
  st: Int16Array; // 8 * S.NUM
  players: [PlayerState, PlayerState];
  delayed: DelayedEffect[];
  pending: PendingChoice | null;
  /** 動きの記録(検証用のタイムライン。scripts/timeline.ts が付ける。探索のクローンには入れない) */
  log?: LogEntry[];
}

export interface LogEntry { turn: number; side: number; depth: number; text: string }

// ---- 静的定義 ----

export type CardKind = "attack" | "skill" | "keyOrder" | "fate";

/** 対象の形 */
export type TargetSpec =
  | "none"
  | "enemy" // 生きている敵1体(挑発を考慮)
  | "enemyAny" // 生きている敵1体(挑発を無視)
  | "ally" // 生きている味方1体
  | "allyAny" // 味方1体(死亡も含む。運命の札・復活)
  | "allyDead" // 死亡した味方1体
  | "anyOther" // 自身以外の生きている覚醒体
  | "any"; // 生きている覚醒体

export interface PlayArgs {
  target: number; // -1 = なし
  choice: number;
}

export interface CardDef {
  id: number;
  key: string; // 一意の名前(例 "アルバ/3")
  name: string;
  kind: CardKind;
  /** 数字 = 行動力消費、"null" = 消費なし、"x" = 残りすべて */
  cost: number | "null" | "x";
  asAttack?: boolean; // 「攻撃」として扱う
  derived?: boolean; // 派生カード
  uses?: number; // ○回使用可能
  prepare?: number; // 準備
  phantom?: boolean; // 幻影
  retain?: boolean; // 保有(手札で働く)。hook は常に CARDS[origDefId] を見る
  unplayable?: boolean; // 自分では使えない(変化前の保有カードなど)
  choices?: number; // 選択肢の数(既定 1)
  choiceOnce?: boolean; // 1度選んだ選択肢は2度と選べない(春の詩集)
  choiceLabels?: string[];
  text?: string; // 効果文(表示用)
  target: TargetSpec | ((choice: number, g: GameState, c: CardInst) => TargetSpec);
  play: (ctx: Ctx, a: PlayArgs) => void;
  /** 保有:手札にある時、カードが使われた後 */
  retainAfterPlay?: (ctx: Ctx, self: CardInst, played: CardInst) => void;
  /** 保有:手札にある時、自分のターン終了時 */
  retainTurnEnd?: (ctx: Ctx, self: CardInst) => void;
  /** 保有:手札にある時、自分のターン開始時(ドローの後) */
  retainTurnStart?: (ctx: Ctx, self: CardInst) => void;
  /** 運命の札の hook(装備時に働く) */
  fate?: FateHooks;
}

export interface FateHooks {
  onEquip?: (ctx: Ctx, unit: number) => void;
  onTurnStart?: (ctx: Ctx, unit: number) => void;
  onTurnEnd?: (ctx: Ctx, unit: number) => void;
  onDeath?: (ctx: Ctx, unit: number) => void;
  /** 致死を防いだら true */
  onBeforeDeath?: (ctx: Ctx, unit: number) => boolean;
  /** 装備者が敵を撃破した。overkill = 余ったダメージ */
  onKill?: (ctx: Ctx, unit: number, victim: number, overkill: number) => void;
  onCleanse?: (ctx: Ctx, unit: number, removed: number) => void;
  /** 装備者が与えるダメージ・治癒・シールドの%加算(攻撃・スキル・狂気解放の別と、ダメージ/治癒/シールドの別を見る) */
  powerPct?: (g: GameState, unit: number, src: SourceKind, aspect: Aspect) => number;
  /** 味方全員(actor)に効く%加算(理性の灯火など) */
  teamPowerPct?: (g: GameState, owner: number, actor: number, src: SourceKind, aspect: Aspect) => number;
  /** 「攻撃」の対象を選べるようにする(寵愛・忘却の手・欲望の海・深海の呼び声) */
  attackTargetSpec?: TargetSpec;
  /** 「攻撃」の対象を変える(切断と危害・臨界点・鏡の中の人) */
  overrideAttackTarget?: (ctx: Ctx, unit: number, defaultTarget: number) => number;
  beforeBurst?: (ctx: Ctx, unit: number) => void;
  afterBurst?: (ctx: Ctx, unit: number) => void;
  onAllyBurst?: (ctx: Ctx, owner: number, actor: number) => void;
  onAttackBefore?: (ctx: Ctx, unit: number, target: number) => void;
  /** 「攻撃」(として扱う物も含む)が1体に当たる直前。全体・多段・貫通先にも1回ずつ(臨界点) */
  onAttackHitBefore?: (ctx: Ctx, unit: number, target: number) => void;
  /** dealt = その「攻撃」で与えた量の合計、hits = 当てた体数、final = 計算後のダメージの合計(バリアで止まった分も含む) */
  onAttackAfter?: (ctx: Ctx, unit: number, target: number, dealt: number, hits: number, final: number) => void;
  onAllyAttack?: (ctx: Ctx, owner: number, actor: number) => void;
  onSkillAfter?: (ctx: Ctx, unit: number, card: CardInst) => void;
  onEnemySkill?: (ctx: Ctx, owner: number, card: CardInst) => void;
  onEnemyKeyOrder?: (ctx: Ctx, owner: number, card: CardInst) => void;
  /** 装備者のカードの行動力消費を変える(悟りなど)。返り値が新しい消費 */
  modCost?: (g: GameState, unit: number, card: CardInst, cost: number) => number;
  onDamaged?: (ctx: Ctx, unit: number, attacker: number, dealt: number, isAttack: boolean) => void;
  onLoseLife?: (ctx: Ctx, unit: number, lost: number) => void;
  /** ライフを失って得る狂気の倍率(海の夢 = 2) */
  madnessOnLoseLifeMul?: number;
  onAllyDeath?: (ctx: Ctx, owner: number, dead: number) => void;
  onEnemyDeath?: (ctx: Ctx, owner: number, dead: number) => void;
  onAllyRevive?: (ctx: Ctx, owner: number, revived: number) => void;
  /** 手札上限の増減(記憶螺旋 +2 など) */
  handLimit?: number;
  /** 装備の代わりに別のことをする(旅の荷物)。true なら装備しない */
  playInstead?: (ctx: Ctx, target: number, cost: number) => boolean;
}

export const enum Aspect {
  Damage = 1,
  Heal = 2,
  Shield = 4,
  All = 7,
}

export const enum SourceKind {
  Attack = 1,
  Skill = 2,
  Burst = 4,
  Other = 8,
}

export interface CharDef {
  key: string;
  name: string;
  attr: "守護" | "闘争" | "知恵" | "凶星" | "祝福";
  hp: number;
  skills: string[]; // CardDef.key × 3
  burst: {
    target: TargetSpec | ((choice: number, g: GameState, c: CardInst) => TargetSpec);
    choices?: number;
    text?: string;
    play: (ctx: Ctx, a: PlayArgs) => void;
  };
}

export interface Team {
  chars: string[]; // CharDef.key × 4(並び順)
  keyOrders: string[]; // CardDef.key × 2
  fates: string[]; // CardDef.key × 4
}

/** カード効果から呼ぶ道具。実装は core.ts */
export interface Ctx {
  g: GameState;
  side: Side;
  self: number; // 使った覚醒体(-1 = 人)
  card: CardInst | null;
  src: SourceKind;
}
