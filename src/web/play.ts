// 確認用の対戦ページ。配置は実機の戦闘画面(Android 16:9 のステージ 1920×1080。大きさは実機のまま)、見た目はシンプル。
// 縦持ちではステージを90度回して横画面にする(artifact のタブが上に出るので、縦のまま表示して中身だけ横にする)。
// 操作は実機に合わせる(旧 Neon B0 のレビュー・Neon B0 2通目を反映):
//  手札を押す → 指の上に効果文入りの大きいカード。使えるカードは持ち上がり、使うキャラの足元が光り、対象に黄色い輪
//    (使えないカード・相手の番は、押している間だけ大きいカードで読める)
//  そのまま動かす → カードが指に付いてくる → 盤面まで上げて離す(枠が金色):対象なしは使う/対象ありはカードが真ん中で止まり、キャラをタップして選ぶ(実機:スライドで対象は選ばない)/手札へ戻すとやめる
//  離さずにタップ → 選んだまま。対象の輪をタップで使う/対象なしはもう一度タップ/対象ありはもう一度タップでやめる/空いている所のタップでやめる
//  「解放」が光っているキャラをタップ → 狂気解放を選ぶ(対象なしはもう一度タップ)
import {
  S, isAttackCard, newGame, legalActions, step, cloneGame, gu, gs, alive, effCost, handLimit, U, CARDS, CHAR_LIST,
  aKind, aIndex, aTarget, aChoice, AK, pack, type GameState, type Action, type Team, type Side,
} from "../engine/index.ts";
import { STATUS, Kind, Expire } from "../engine/rules/statusTable.ts";
import { PROTO_TEAMS, randomTeam } from "../verify/teams.ts";
import { CARD_TEXT, BURST_TEXT, STATUS_LABEL } from "./texts.ts";
import { attrIcon, fateArt, ATTR } from "./art.ts";
import { beamMove } from "../ai/beam.ts";

// ---------- 再生(動きの記録):scripts/build-replay.mjs が REPLAY_GAMES を入れる ----------
type ReplayGame = { meta: { seed: number; teams: (Team & { side: string })[]; actions: number[]; winner: number; turns: number } };
declare const REPLAY_GAMES: ReplayGame[] | undefined;
const RP = typeof REPLAY_GAMES !== "undefined" ? REPLAY_GAMES : null;
let rpGame = 0, rpK = 0, rpMark: number[] = []; // rpMark[k] = k 手目の前の g.log の長さ

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const SIDE = ["A", "B"];
const W = 1920;
// 覚醒体の位置(slot0=前列)。実機の 2340 幅の位置から中央寄せで -210。x は中心、y はプレートの中心
const X_ME = [758, 570, 380, 188], Y_ME = [632, 640, 648, 655];
const X_OP = [1163, 1353, 1542, 1733], Y_OP = [632, 640, 648, 656];
const HAND_TOP = 812, HAND_W = 1300, CARD_W = 232, CARD_H = 350;
const FIX_TOP = 190; // 対象ありのカードを止める高さ(前列の2体の輪の間。0.85 倍の見た目は y=242〜540 で、3行以上のバナーとも重ならない)
const PLAY_LINE = HAND_TOP - 80; // 対象なしのカードは、指がここより上で離すと使う(プレートの下端より上)

let g: GameState;
let history: GameState[] = [];
let log: string[] = [];
let sel: number | null = null; // 手札の index、または -1-u(狂気解放)
let selChoice: number | null = null;
let dropTarget = -1; // 選択肢つきカードを対象に使う時の対象(選択のモーダルの後で使う)
let choiceOpen = false; // 選択肢つきカードの選択のモーダルを出しているか(使う時だけ開く)
let peek: number | null = null; // 使えないカード・相手の番に押して読んでいる手札
let pickSel: number | null = null; // 山札から選ぶ等のモーダルで選んでいる手(確認で決める)
let pickHidden = false; // モーダルの「カードを隠す」で盤面を見ている
let tipTimer = 0; // 手札を押し続けた時の状態説明
let armed = false; // 対象ありのカードを上げて、真ん中で止めている(キャラをタップして選ぶ)
let fresh = new Set<number>(); // 今の行動で手札に入ったカードの uid(入ってくる動き)
let pops: { u: number; text: string; cls: string; html?: string }[] = [];
/** 1回だけの動き:攻撃した側は敵の方へ前に出る、受けた側は震える(実機の動画 2026-12-14 14:57) */
let lungeU = -1, hitSet = new Set<number>();
/** 状態のアイコンの色(毒は紫など)。無い物はバフ青・デバフ赤 */
const ST_COLOR: Record<string, string> = {
  毒: "#8e4fd0", 出血: "#b3243a", 麻痺: "#d9b23a", 完全麻痺: "#b8902a", 纏着: "#5f8a3a", 軟化: "#c4607e", 堅固: "#7d8b99", 強化: "#e0862a", 倦怠: "#6b6b8f",
  弱点: "#d0504a", 鈍化: "#4b6fa0", 重傷: "#7d1d2d", 虚無: "#3d2d63", 昏睡: "#5d5d80", 昏睡耐性: "#4d4d66", バリア: "#5aa8de", 反撃: "#c07030", 蓄力: "#d8b438",
  特効: "#e0603c", 一時特効: "#e07a50", 挑発: "#c43c3c", 死闘: "#5a1a1a", 罪の印: "#6a2040", カード阻害: "#8a3a6a", 狂気封印: "#8a6a20", 認知錯乱: "#6a4a8a",
};
function stIcon(s: number, v: number, big = false): string {
  const lab = STATUS_LABEL[s], k = STATUS[s]?.kind;
  const c = ST_COLOR[lab] ?? (k === Kind.Buff ? "#2d6aa0" : k === Kind.Debuff ? "#a02d3c" : "#7a6a3a");
  return `<span class="si${big ? " big" : ""}" style="--c:${c}" title="${esc(lab)}${v}"><b>${esc([...lab][0])}</b>${v > 1 || big ? `<sub>${v}</sub>` : ""}</span>`;
}
let played: { name: string; text: string; c: string }[] = [];
let note = "", noteUntil = 0, holdUntil = 0; // インフォバー(上)に一時的に出す物。hold 中は CPU を待たせる
let viewSide: Side = 0; // 左(手前)に出している側
let cpuTimer = 0, turnTimer = 0, noteTimer = 0, flipTimer = 0;
let mullMask = 0;
let swallowAt = 0; // 手札の pointerup の時刻(次の pointerdown までの合成 click を1回だけ無視)
let view = { s: 1, rot: false };

const isCpu = (s: number) => !!RP || (($(s === 0 ? "ctlA" : "ctlB") as HTMLSelectElement).value === "c");
const humans = () => [0, 1].filter((s) => !isCpu(s)) as Side[];
/** 左に出すべき側:片方だけ人ならその人、両方人なら番の側、両方 CPU なら A */
function wantSide(): Side { const h = humans(); return h.length === 1 ? h[0] : h.length === 0 ? 0 : g.active; }
const canAct = () => g.winner === -1 && g.phase === 0 && !isCpu(g.active) && g.active === viewSide;
const charOf = (u: number) => CHAR_LIST[g.charIds[u]];
const unitName = (u: number) => `${SIDE[u >> 2]}・${charOf(u).name}`;
const textOf = (defId: number) => CARD_TEXT[CARDS[defId].key] ?? CARDS[defId].text ?? "";
const burstText = (u: number) => { const ch = charOf(u); return BURST_TEXT[ch.key] ?? ch.burst?.text ?? ""; };
/** カードの持ち主の名前(手札の外のカードは key の「キャラ名/」から) */
function ownerName(defId: number, owner: number): string | null {
  const d = CARDS[defId];
  if (d.kind === "fate") return null;
  if (owner >= 0) return charOf(owner).name;
  const k = d.key.split("/");
  return k.length > 1 ? k[0] : null;
}
function colorOf(defId: number, owner: number): string {
  if (CARDS[defId].kind === "fate") return "#6a4f9a";
  const nm = ownerName(defId, owner);
  const ch = nm ? CHAR_LIST.find((c) => c && (c.key === nm || c.name === nm)) : undefined;
  return ch ? ATTR[ch.attr] ?? "#777" : "#7a6634";
}
/** 持ち主が昏睡などで行動できない(カードに鎖) */
const locked = (owner: number) => owner >= 0 && alive(g, owner) && (gs(g, owner, S.Coma) > 0 || gs(g, owner, S.BlissfulSleep) > 0);

// ---------- 状態説明(カードを長押しした時。ゲームの説明文が分かっている物はそれ、他は状態の表から) ----------
const GLOSS: Record<string, string> = {
  復活: "覚醒体を死亡状態から復帰させ、そのすべてのカードを山札に戻す。",
  昏睡: "ターン終了まで行動できなくなる。昏睡ダメージを受けると対象は耐性を獲得する。耐性を持つ状態で再び昏睡ダメージを受けた場合、昏睡効果を無効化し、そのダメージを2倍にする。この状態は解除不可。",
  貫通: "後ろで生きている最初の覚醒体にも同じ効果を与える。",
};
function glossary(text: string): { k: string; v: string; cls: string }[] {
  const out: { k: string; v: string; cls: string }[] = [];
  const seen = new Set<string>();
  const add = (k: string, v: string, cls: string) => { if (!seen.has(k)) { seen.add(k); out.push({ k, v, cls }); } };
  for (const k of Object.keys(GLOSS)) if (text.includes(k)) add(k, GLOSS[k], k === "昏睡" ? "d" : "b");
  STATUS_LABEL.forEach((lab, s) => {
    if (!lab || /^ロータン/.test(lab) || seen.has(lab)) return;
    if (lab.length < 2 ? !new RegExp(`(^|[^一-龥])${lab}([^一-龥]|$)`).test(text) : !text.includes(lab)) return; // 1文字(毒・力)は漢字に挟まれていない時だけ(「麻痺と毒」「毒5」は拾い「蓄力」「行動力」は拾わない)
    const m = STATUS[s];
    if (!m) return;
    const kind = m.kind === Kind.Buff ? "バフ" : m.kind === Kind.Debuff ? "デバフ" : "状態";
    const ex = m.expire === Expire.OwnTurnEnd ? "付けられた側のターン終了時に消える" : m.expire === Expire.OwnTurnStart ? "付けられた側の次のターン開始時に消える" : "時間では消えない";
    add(lab, `${kind}。${m.removable ? "解除できる" : "解除不可"}。${ex}${m.max > 1 ? `。最大${m.max}` : ""}。`, m.kind === Kind.Debuff ? "d" : "b");
  });
  return out;
}
/** カード(left〜left+w)の横に状態説明。右に入らない時は左に出す */
function showTip(text: string, left: number, w: number, y: number) {
  const items = glossary(text);
  const t = $("tip");
  if (!items.length) { t.hidden = true; return; }
  t.innerHTML = `<h4>状態説明</h4>` + items.map((i) => `<p><b class="${i.cls}">${esc(i.k)}</b>${esc(i.v)}</p>`).join("");
  t.hidden = false;
  const tw = t.offsetWidth; // 幅は CSS の #tip だけで決める
  t.style.left = `${left + w + 12 + tw > W ? Math.max(0, left - tw - 12) : left + w + 12}px`; t.style.top = `${y}px`;
}
const hideTip = () => { $("tip").hidden = true; };

function cpuTick() {
  clearTimeout(cpuTimer);
  if (RP || !g || g.winner !== -1 || !isCpu(g.active) || !$("menu").hidden) return;
  if (peek !== null) { cpuTimer = setTimeout(cpuTick, 300) as unknown as number; return; } // 手札を押して読んでいる間は待つ
  const wait = Math.max(800, holdUntil - Date.now()); // キャラの詳細を見ている間は待つ
  cpuTimer = setTimeout(() => {
    if (g.winner !== -1 || !isCpu(g.active)) return;
    if (peek !== null || drag || Date.now() < holdUntil) return cpuTick(); // 手札を押している間・詳細を見ている間は待つ
    act(beamMove(g, { width: 16 }));
  }, wait) as unknown as number;
}

// ---------- 画面の大きさ(縦持ちはステージを90度回す) ----------
function fit() {
  const st = $("stage"), w = visualViewport?.width ?? innerWidth, h = visualViewport?.height ?? innerHeight;
  const rot = h > w;
  const s = rot ? Math.min(h / 1920, w / 1080) : Math.min(w / 1920, h / 1080);
  st.style.transform = `translate(-50%,-50%)${rot ? " rotate(90deg)" : ""} scale(${s})`;
  view = { s, rot };
}
/** 画面の座標 → ステージの座標 */
function toStage(cx: number, cy: number): [number, number] {
  const r = $("stage").getBoundingClientRect();
  return view.rot ? [(cy - r.top) / view.s, (r.right - cx) / view.s] : [(cx - r.left) / view.s, (cy - r.top) / view.s];
}
function onResize() { // ドラッグ中に大きさが変わったらキャンセル
  fit();
  if (!drag) return;
  try { $("stage").releasePointerCapture(drag.id); } catch { /* もう外れている */ }
  drag = null;
  if (peek !== null) { peek = null; clearTimeout(tipTimer); hideTip(); } // 読んでいただけ:モーダルの選択・隠す状態は残す
  else clearSel();
  render();
}
addEventListener("resize", onResize);
visualViewport?.addEventListener("resize", onResize);

// ---------- 対戦 ----------
/** 対戦を始める・戻す時に、遅れて動くタイマーと演出を止める */
function resetTimers() { clearTimeout(flipTimer); clearTimeout(turnTimer); clearTimeout(noteTimer); $("turnBn").classList.remove("on"); fresh = new Set(); pops = []; }
function teamOf(v: string): Team { return v === "r" ? randomTeam((Date.now() ^ (Math.random() * 1e9)) >>> 0) : PROTO_TEAMS[Number(v)]; }
function rpLoad(gi: number, upto: number) {
  const m = RP![gi].meta;
  rpGame = gi;
  g = newGame([m.teams[0], m.teams[1]], m.seed);
  g.log = [];
  rpMark = [];
  for (rpK = 0; rpK < upto && rpK < m.actions.length; rpK++) { rpMark.push(g.log.length); rpNote(m.actions[rpK]); step(g, m.actions[rpK]); }
  history = []; log = []; played = []; note = ""; holdUntil = 0;
  resetTimers(); clearSel(); viewSide = 0;
  render();
}
/** 再生:マリガンとターン終了は engine の記録に出ないので、ここで1行足す */
function rpNote(a: Action) {
  const k = aKind(a);
  if (k === AK.Mulligan || k === AK.EndTurn) g.log!.push({ turn: g.turn, side: g.active, depth: 0, text: describe(a) });
}
let rpTimer = 0;
/** 自動:1手ずつ、動きが見える間をあけて進める(ターンが変わる時は少し長く) */
function rpAuto(on: boolean) {
  clearTimeout(rpTimer);
  $("rpAuto").classList.toggle("on", on);
  $("rpAuto").textContent = on ? "■ 止める" : "▶ 自動";
  if (!on) return;
  const tick = () => {
    if (!RP || rpK >= RP[rpGame].meta.actions.length) return rpAuto(false);
    const t = g.turn;
    rpNext();
    rpTimer = setTimeout(tick, g.turn !== t ? 1900 : 1300) as unknown as number;
  };
  tick();
}
function rpNext() {
  const acts = RP![rpGame].meta.actions;
  if (rpK >= acts.length) return;
  rpMark.push(g.log!.length);
  rpNote(acts[rpK]);
  act(acts[rpK]); rpK++;
}
function rpNextTurn() {
  const acts = RP![rpGame].meta.actions, t = g.turn;
  if (rpK >= acts.length) return;
  while (rpK < acts.length && g.turn === t && g.winner === -1) { rpMark.push(g.log!.length); rpNote(acts[rpK]); step(g, acts[rpK]); rpK++; }
  pops = []; fresh = new Set(); render();
}
function rpPrevTurn() {
  if (rpK === 0) return;
  const t = g.turn;
  let k = rpK - 1;
  // 今のターンの初めへ。もう初めなら1つ前のターンの初めへ
  const turnAt = (n: number) => { rpLoad(rpGame, n); return g.turn; };
  let target = 0;
  for (let n = k; n >= 0; n--) { if (turnAt(n) < t) { target = n + 1; break; } }
  rpLoad(rpGame, target === rpK ? Math.max(0, target - 1) : target);
}
/** 記録の1行(番号付き)。番号は g.log の通し番号 */
function rpLine(i: number, cur: boolean): string {
  const e = g.log![i];
  return `<li class="d${Math.min(e.depth, 3)}${cur ? " cur" : ""}"><i>#${i + 1}</i>${esc(e.text)}</li>`;
}
function rpRender() {
  if (!RP) return;
  const m = RP[rpGame].meta, from = rpMark.length ? rpMark[rpMark.length - 1] : 0, L = g.log!;
  $("rpNow").innerHTML = `<div class="hd">試合${rpGame + 1} ・ ${rpK}/${m.actions.length}手 ・ ターン${g.turn}${g.winner !== -1 ? " ・ " + (g.winner === 2 ? "引き分け" : SIDE[g.winner] + "の勝ち") : ""}</div><ol>${L.slice(from).map((_, j) => rpLine(from + j, true)).join("") || "<li>(まだ動いていない)</li>"}</ol>`;
  ($("rpNext") as HTMLButtonElement).disabled = rpK >= m.actions.length;
  ($("rpPrev") as HTMLButtonElement).disabled = rpK === 0;
  const el = $("rpNow").querySelector("ol"); if (el) el.scrollTop = 0;
}
function start() {
  if (RP) return rpLoad(rpGame, 0);
  const first = ($("first") as HTMLSelectElement).value;
  const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  g = newGame([teamOf(($("teamA") as HTMLSelectElement).value), teamOf(($("teamB") as HTMLSelectElement).value)], seed, first === "r" ? undefined : (Number(first) as Side));
  history = [];
  log = [`対戦開始。先攻は ${SIDE[g.firstSide]}(後攻に「後の先」)`];
  resetTimers(); clearSel(); played = []; note = ""; holdUntil = 0; mullMask = 0;
  viewSide = wantSide();
  $("menu").hidden = true;
  render();
}

function describe(a: Action): string {
  const k = aKind(a);
  if (k === AK.Mulligan) { let n = 0; for (let m = aIndex(a); m; m >>= 1) n += m & 1; return `${SIDE[g.active]} がマリガン(${n}枚置き換え)`; }
  if (k === AK.EndTurn) return `${SIDE[g.active]} がターン終了`;
  if (k === AK.Pending) return `選択:${CARDS[g.pending!.options[aIndex(a)]].name}`;
  const t = aTarget(a);
  if (k === AK.Burst) return `${unitName(aIndex(a))} の狂気解放${t >= 0 ? " → " + unitName(t) : ""}`;
  const c = g.players[g.active].hand[aIndex(a)];
  const d = CARDS[c.defId];
  const ch = d.choiceLabels ? `(${d.choiceLabels[aChoice(a)]})` : "";
  return `${c.owner >= 0 ? unitName(c.owner) + " の" : SIDE[g.active] + " が"}「${d.name}」${ch}${t >= 0 ? " → " + unitName(t) : ""}`;
}

function showNote(html: string, ms: number, hold = false) {
  note = html; noteUntil = Date.now() + ms;
  if (hold) holdUntil = noteUntil;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { note = ""; renderBanner(); }, ms) as unknown as number;
  renderBanner();
}

function act(a: Action) {
  const k = aKind(a);
  const line = describe(a);
  if (k === AK.PlayCard || k === AK.Burst) {
    let name: string, text: string, c: string;
    if (k === AK.Burst) { const u = aIndex(a); name = `${charOf(u).name} の狂気解放`; text = burstText(u); c = "#b8962e"; }
    else { const cd = g.players[g.active].hand[aIndex(a)]; name = CARDS[cd.defId].name; text = textOf(cd.defId); c = colorOf(cd.defId, cd.owner); }
    played.push({ name, text, c });
    if (Date.now() >= holdUntil) showNote(`<b class="mc">${esc(name)}</b><span>${esc(text)}</span>`, 1800);
  }
  const before: number[] = [];
  for (let u = 0; u < 8; u++) before.push(gu(g, u, U.Hp), gu(g, u, U.Shield), gu(g, u, U.Alive), gu(g, u, U.Madness));
  const stBefore: number[][] = [];
  for (let u = 0; u < 8; u++) { const r: number[] = []; for (let s = 0; s < STATUS_LABEL.length; s++) r.push(gs(g, u, s)); stBefore.push(r); }
  const phaseBefore = g.phase, turnBefore = g.turn, activeBefore = g.active;
  const actorU = k === AK.Burst ? aIndex(a) : k === AK.PlayCard ? g.players[g.active].hand[aIndex(a)].owner : k === AK.Pending ? g.pending?.sourceUnit ?? -1 : -1;
  const uidsBefore = new Set([...g.players[0].hand, ...g.players[1].hand].map((c) => c.uid));
  const deckUids = new Set(g.players[g.active].deck.map((c) => c.uid));
  history.push(cloneGame(g));
  if (history.length > 300) history.shift();
  step(g, a);
  pops = [];
  const ch: string[] = [];
  hitSet = new Set();
  // 攻撃した側:敵のライフ・シールド・バリアが減った時だけ、敵の方へ一瞬前に出る
  lungeU = -1;
  for (let u = 0; u < 8; u++) if (actorU >= 0 && (u >> 2) !== (actorU >> 2) && (gu(g, u, U.Hp) < before[u * 4] || gu(g, u, U.Shield) < before[u * 4 + 1] || gs(g, u, S.Barrier) < stBefore[u][S.Barrier])) lungeU = actorU;
  for (let u = 0; u < 8; u++) {
    const dh = gu(g, u, U.Hp) - before[u * 4], ds = gu(g, u, U.Shield) - before[u * 4 + 1], dm = gu(g, u, U.Madness) - before[u * 4 + 3];
    const died = before[u * 4 + 2] === 1 && !alive(g, u), rev = before[u * 4 + 2] === 0 && alive(g, u);
    const parts: string[] = [];
    if (dh) { parts.push(`ライフ${dh > 0 ? "+" : ""}${dh}`); pops.push({ u, text: (dh > 0 ? "+" : "") + dh, cls: dh > 0 ? "heal" : "dmg" }); }
    if (ds) { parts.push(`シールド${ds > 0 ? "+" : ""}${ds}`); if (!dh) pops.push({ u, text: (ds > 0 ? "+" : "") + ds, cls: "sh" }); }
    if (dm > 0 && alive(g, u) && !dh && !ds) pops.push({ u, text: `+${dm}`, cls: "md" });
    if (died) { parts.push("撃破"); pops.push({ u, text: "撃破", cls: "ko" }); }
    // 受けた:ライフ・シールドが減った/バリアが減った → 震える
    if (dh < 0 || ds < 0 || gs(g, u, S.Barrier) < stBefore[u][S.Barrier]) hitSet.add(u);
    // バフは上矢印、デバフは下矢印と状態のアイコン(増えた分)
    if (alive(g, u)) for (let s = 0; s < STATUS_LABEL.length; s++) {
      const lab = STATUS_LABEL[s], k = STATUS[s]?.kind, d = gs(g, u, s) - stBefore[u][s];
      if (d <= 0 || !lab || /^ロータン/.test(lab) || (k !== Kind.Buff && k !== Kind.Debuff)) continue;
      const up = k === Kind.Buff;
      pops.push({ u, text: "", cls: up ? "bf" : "db", html: `<span class="ar">${up ? "▲" : "▼"}</span>${stIcon(s, d)}<span>+${d} ${esc(lab)}</span>` });
    }
    if (rev) parts.push("復活");
    if (parts.length) ch.push(`${unitName(u)} ${parts.join(" ")}`);
  }
  log.unshift(line + (ch.length ? `:${ch.join("、")}` : ""));
  // 効果で山札から引いた枚数(ターンの始めのドロー・山札から選んで加える選択は除く)を「+N ドロー」。キーオーダーは前列の味方の上
  if (g.turn === turnBefore && g.active === activeBefore && k !== AK.EndTurn && k !== AK.Mulligan) {
    const pa = g.players[activeBefore];
    // 山札を作り直した(engine は新しいカードを作る)時は、手札に新しく入ったカードを全部ドローと数える(効果で受け取ったカードと重なる時だけ多めに出る)。
    // rebuilt は山札にカードを足す効果でも true になるので、「山札に足す」と「手札に作る」を同時にするカードでは多めに数える(Neon B0 2通目)。engine が実際に引いた枚数を返せるようになったら置き換える
    const rebuilt = pa.deck.some((c) => !deckUids.has(c.uid));
    const drawn = pa.hand.filter((c) => deckUids.has(c.uid) || (rebuilt && !uidsBefore.has(c.uid))).length;
    let at = actorU >= 0 && alive(g, actorU) ? actorU : -1;
    for (let s2 = 0; at < 0 && s2 < 4; s2++) if (alive(g, activeBefore * 4 + s2)) at = activeBefore * 4 + s2;
    if (drawn > 0 && at >= 0) pops.push({ u: at, text: `+${drawn} ドロー`, cls: "draw" });
  }
  fresh = new Set([...g.players[0].hand, ...g.players[1].hand].filter((c) => !uidsBefore.has(c.uid)).map((c) => c.uid));
  if (g.turn !== turnBefore) {
    played = [];
    log.unshift(`── ターン${g.turn}(${SIDE[g.active]} の番)`);
    $("turnBn").innerHTML = `<div class="mc">${SIDE[g.active]} のターン${isCpu(g.active) ? "(CPU)" : ""}</div>`;
    $("turnBn").classList.add("on");
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => $("turnBn").classList.remove("on"), 1100) as unknown as number;
  }
  if (phaseBefore === 1) mullMask = 0;
  if (g.winner !== -1) log.unshift(g.winner === 2 ? "引き分け" : `${SIDE[g.winner]} の勝ち`);
  clearSel();
  // 両方人の時の左右の入れ替えは、ターン終了のダメージ表示を見せてから(0.8秒後)
  const want = wantSide();
  clearTimeout(flipTimer);
  if (want !== viewSide) {
    if (phaseBefore === 1 || g.phase === 1) viewSide = want;
    else flipTimer = setTimeout(() => { viewSide = wantSide(); pops = []; render(); fresh = new Set(); }, 800) as unknown as number; // 新しい番の側の引いたカードも入ってくる動き
  }
  render();
  pops = []; lungeU = -1; hitSet = new Set(); // ダメージ表示・動きは1回だけ(他の再描画で出し直さない)
  if (viewSide === wantSide()) fresh = new Set(); // 手札に入る動きも1回だけ(左右を入れ替える時は入れ替えの後まで残す)
}

function undo() {
  // 片方だけ人の時は、自分が操作できる局面まで戻す(戻した直後に CPU が動き直さないように)
  do {
    const prev = history.pop();
    if (!prev) break;
    g = prev;
  } while (history.length && humans().length === 1 && isCpu(g.active));
  log.unshift("(戻した)");
  resetTimers(); clearSel(); note = "";
  viewSide = wantSide();
  $("menu").hidden = true;
  render();
}

// ---------- 選んでいる手 ----------
function selActs(acts = legalActions(g)): Action[] {
  if (sel === null) return [];
  return acts.filter((a) => (sel! >= 0 ? aKind(a) === AK.PlayCard && aIndex(a) === sel : aKind(a) === AK.Burst && aIndex(a) === -1 - sel!)
    && (selChoice === null || aChoice(a) === selChoice));
}
/** 対象なしで選択肢も決まっている → そのまま使える手 */
function readyNoTarget(cand: Action[]): Action | null {
  if (!cand.length || cand.some((a) => aTarget(a) >= 0)) return null;
  return new Set(cand.map(aChoice)).size === 1 ? cand[0] : null;
}
function needsChoice(): boolean {
  if (sel === null || sel < 0 || selChoice !== null) return false;
  return !!CARDS[g.players[g.active].hand[sel].defId].choiceLabels && new Set(selActs().map(aChoice)).size > 1;
}
/** 選択・モーダルの選択・状態説明をまとめて戻す */
function clearSel() { sel = null; selChoice = null; dropTarget = -1; choiceOpen = false; pickSel = null; pickHidden = false; armed = false; clearTimeout(tipTimer); hideTip(); } // #float の表示は syncSel だけで決める
const usableCard = (i: number) => canAct() && !g.pending && legalActions(g).some((a) => aKind(a) === AK.PlayCard && aIndex(a) === i);

// ---------- 描画 ----------
/** 状態の一覧(full:正式名。plain:文字だけ) */
function statusList(u: number, full: boolean): { text: string; cls: string; s?: number; v?: number }[] {
  const r: { text: string; cls: string; s?: number; v?: number }[] = [];
  const sh = gu(g, u, U.Shield);
  if (sh) r.push({ text: `シールド${sh}`, cls: "s" });
  for (let s = 0; s < STATUS_LABEL.length; s++) {
    const v = gs(g, u, s), lab = STATUS_LABEL[s];
    if (!v || !lab || /^ロータン/.test(lab)) continue;
    const k = STATUS[s]?.kind;
    r.push({ text: `${full ? lab : lab.slice(0, 2)}${v > 1 ? v : ""}`, cls: k === Kind.Buff ? "b" : k === Kind.Debuff ? "d" : "o", s, v });
  }
  return r;
}
const statusPlain = (u: number) => statusList(u, true).map((x) => x.text).join(" ");
/** 名前を途中で割らない大きさ(・で改行してよい) */
function nameHtml(name: string): string {
  const parts = name.split("・");
  const longest = Math.max(...parts.map((p) => p.length));
  const fs = longest >= 5 ? 24 : longest >= 4 ? 28 : 30;
  return `<span style="font-size:${fs}px">${parts.map(esc).join("・<br>")}</span>`;
}

function unitHtml(u: number, left: boolean, burstable: Set<number>): string {
  const ch = charOf(u), slot = u & 3;
  const x = (left ? X_ME : X_OP)[slot] - 100, y = (left ? Y_ME : Y_OP)[slot] - 262;
  const hp = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp), md = gu(g, u, U.Madness), f = gu(g, u, U.FateDefId);
  const cls = ["unit", left ? "" : "en", alive(g, u) ? "" : "dead", alive(g, u) && md >= 100 ? "full" : "", burstable.has(u) ? "bst" : "", lungeU === u ? "lunge" : "", hitSet.has(u) ? "hit" : ""].filter(Boolean).join(" ");
  const pop = pops.filter((p) => p.u === u).map((p, k) => `<div class="pop ${p.cls}" style="--k:${k}">${p.html ?? esc(p.text)}</div>`).join("");
  return `<div class="${cls}" data-u="${u}" style="left:${x}px;top:${y}px;--dx:${left ? 80 : -80}px">
    <div class="fig" style="--ac:${ATTR[ch.attr] ?? "#777"}">${nameHtml(ch.name)}</div>
    <div class="plate"><div class="bg"></div>${attrIcon(ch.attr).replace('class="attr"', 'class="att"')}
      <div class="hp"><i style="width:${(100 * hp) / mx}%"></i><b>${alive(g, u) ? hp : "死亡"}</b></div>
      <div class="md">${md >= 100 ? "" : `<i style="width:${md}%"></i>`}<b>${md >= 100 && alive(g, u) ? "解放" : md}</b></div>
      <div class="fate">${f ? fateArt(CARDS[f].name) : ""}</div></div>
    <div class="sts">${statusList(u, false).map((x) => x.s === undefined ? `<span class="st ${x.cls}">${esc(x.text)}</span>` : stIcon(x.s, x.v!)).join("")}</div>${pop}</div>`;
}

function costOf(side: number, i: number): string {
  const c = g.players[side].hand[i], d = CARDS[c.defId];
  return d.cost === "null" ? "" : d.cost === "x" ? "X" : String(effCost(g, side as Side, c));
}
function tagsOf(side: number, i: number): string {
  const c = g.players[side].hand[i], d = CARDS[c.defId];
  return [d.uses ? `残り${c.usesLeft}` : "", d.prepare ? `準備${d.prepare}` : "", d.phantom ? "幻影" : "", c.bonusDmg ? `+${c.bonusDmg}` : "", c.powerPctMod ? `+${c.powerPctMod}%` : "", c.buriedPain ? `痛み${c.buriedPain}` : ""].filter(Boolean).join(" ");
}
function face(defId: number, owner: number, cost: string, cls = "", attrs = "", style = "", tag = ""): string {
  const d = CARDS[defId];
  const pic = d.kind === "fate" ? fateArt(d.name) : esc(ownerName(defId, owner) ?? "キーオーダー");
  return `<button class="card${cls}" ${attrs} style="--ac:${colorOf(defId, owner)};${style}">
    <div class="top"><span class="cost mc">${cost}</span><span class="nm mc">${esc(d.name)}</span></div>
    <div class="pic">${pic}${tag ? `<span class="tag">${esc(tag)}</span>` : ""}</div>
    <div class="tx">${esc(textOf(defId))}</div></button>`;
}
function handPos(i: number, n: number) {
  const step = n > 1 ? Math.min(CARD_W + 8, (HAND_W - CARD_W) / (n - 1)) : 0;
  const left = (HAND_W - (step * (n - 1) + CARD_W)) / 2 + step * i;
  const m = i - (n - 1) / 2;
  return { left, top: Math.min(24, m * m * 1.5), rot: n > 1 ? m * 2.2 : 0 };
}

function renderBanner() {
  const b = $("banner");
  let html = "";
  const pc = peek !== null ? g.players[viewSide].hand[peek] : undefined;
  if (pc) { // 押して読んでいる(使えない・相手の番)
    const c = pc;
    html = `<b class="mc">${esc(CARDS[c.defId].name)}</b><span>${esc(textOf(c.defId))}</span><em>${!canAct() ? "相手の番" : g.pending ? "カードを選んでいる途中" : locked(c.owner) ? `${esc(charOf(c.owner).name)}が行動できない(${gs(g, c.owner, S.Coma) ? "昏睡" : "極上の睡眠"})` : c.owner >= 0 && isAttackCard(CARDS[c.defId]) && gs(g, c.owner, S.Paralyze) > 0 ? `${esc(charOf(c.owner).name)}が麻痺で「攻撃」を使えない` : "今は使えません"}</em>`;
  }
  if (!html && note && Date.now() < noteUntil) html = note;
  if (!html && g.winner !== -1) html = `<b class="mc">${g.winner === 2 ? "引き分け" : `${SIDE[g.winner]} の勝ち`}</b><span>設定から新しい対戦</span>`;
  if (!html && !RP && g.phase === 0 && isCpu(g.active)) html = `<span>${SIDE[g.active]}(CPU)が考えています…</span>`;
  if (!html && sel !== null && canAct()) {
    const me = g.active;
    let head: string, body: string;
    if (sel >= 0) { const c = g.players[me].hand[sel], d = CARDS[c.defId]; head = d.name + (selChoice !== null && d.choiceLabels ? `(${d.choiceLabels[selChoice]})` : ""); body = textOf(c.defId); }
    else {
      const u = -1 - sel, sts = statusPlain(u);
      head = `${charOf(u).name} の狂気解放`;
      body = `${burstText(u)}(今:ライフ ${gu(g, u, U.Hp)}/${gu(g, u, U.MaxHp)}${sts ? "・" + sts : ""})`;
    }
    const cand = selActs();
    const hint = cand.some((a) => aTarget(a) >= 0)
      ? (armed ? "黄色い輪の対象をタップ(他をタップでやめる)" : "黄色い輪の対象をタップ(もう一度カードをタップでやめる)")
      : sel >= 0 ? "もう一度タップか盤面へドラッグで使う" : "もう一度タップで解放";
    html = `<b class="mc">${esc(head)}</b><span>${esc(body)}</span><em>${hint}</em>`;
  }
  b.innerHTML = html;
  b.classList.toggle("on", !!html);
}

/** DOM を作り直さず、選択の見た目(手札の .sel・キャラの .tgt/.actor・効果文・真ん中で止めたカード)だけ変える。押した指の起点の要素を消さない。
 *  指を離している間の #float(真ん中で止めたカード)はここだけで決める(Neon B0 2通目:armed の後片付けの漏れを構造でなくす) */
function syncSel() {
  const human = canAct();
  if (!human || sel === null || sel < 0 || choiceOpen || !!g.pending) armed = false;
  const targets = new Set<number>();
  if (human) for (const a of selActs()) if (aTarget(a) >= 0) targets.add(aTarget(a));
  const actor = sel === null || !human ? -1 : sel >= 0 ? g.players[g.active].hand[sel]?.owner ?? -1 : -1 - sel;
  const n = g.players[viewSide].hand.length;
  for (const el of document.querySelectorAll<HTMLElement>("#hand .card[data-i]")) {
    const i = Number(el.dataset.i), p = handPos(i, n), on = sel === i && human;
    el.classList.toggle("sel", on);
    el.classList.toggle("drag", on && armed); // 真ん中で止めている間は手札の元の場所は薄く
    el.style.top = `${p.top - (on ? 30 : 0)}px`;
  }
  for (const el of document.querySelectorAll<HTMLElement>(".unit[data-u]")) {
    const u = Number(el.dataset.u);
    el.classList.toggle("tgt", targets.has(u));
    el.classList.toggle("actor", u === actor);
  }
  if (!drag) { // 押している間・ドラッグ中の #float は pointer の処理が持つ
    const f = $("float");
    if (armed && sel !== null && sel >= 0) {
      floatCard(sel, false);
      f.className = "drag fixed";
      f.style.left = `${W / 2 - CARD_W / 2}px`; f.style.top = `${FIX_TOP}px`;
    } else f.hidden = true;
  }
  renderBanner();
}

/** 選択のモーダルの見た目だけ変える(金枠・確認・隠す・状態説明)。盤面は作り直さない */
function syncPick() {
  const pick = $("pick");
  pick.classList.toggle("hid", pickHidden);
  for (const el of pick.querySelectorAll<HTMLElement>(".card[data-a]")) el.classList.toggle("on", Number(el.dataset.a) === pickSel);
  const ok = document.getElementById("pickOk") as HTMLButtonElement | null;
  if (ok) ok.disabled = pickSel === null;
  const hb = document.querySelector("#pickHide span");
  if (hb) hb.textContent = pickHidden ? "カードを表示" : "カードを隠す";
  const on = pick.querySelector<HTMLElement>(".card.on");
  if (on && !pickHidden) { const row = on.parentElement as HTMLElement; showTip(textOf(Number(on.dataset.id)), row.offsetLeft + on.offsetLeft, on.offsetWidth, row.offsetTop + on.offsetTop); }
  else hideTip();
}

function renderMulligan() {
  const m = $("mull");
  if (g.phase !== 1 || isCpu(g.active)) { m.hidden = true; return; }
  const p = g.players[g.active];
  m.innerHTML = `<h3 class="mc">${SIDE[g.active]}:置き換えるカードを選ぶ</h3><div class="row">${p.hand.slice(0, 5).map((c, i) => {
    const d = CARDS[c.defId];
    return face(c.defId, c.owner, d.cost === "null" ? "" : d.cost === "x" ? "X" : String(d.cost), (mullMask >> i) & 1 ? " out" : "", `data-m="${i}"`);
  }).join("")}</div><div id="mullTx">タップで置き換え(赤枠)/戻す。効果文はカードに全部書いてあります</div><button class="btn" id="mullOk">確定</button>`;
  m.hidden = false;
}

/** 全部描き直す(選択の見た目は最後に syncSel で付ける) */
function render() {
  fit();
  renderMulligan();
  const me = viewSide, op = (me ^ 1) as Side;
  const acts = legalActions(g);
  const human = canAct();
  const burstable = new Set<number>(), playable = new Set<number>();
  if (human && !g.pending) for (const a of acts) {
    if (aKind(a) === AK.Burst) burstable.add(aIndex(a));
    if (aKind(a) === AK.PlayCard) playable.add(aIndex(a));
  }
  $("hist").innerHTML = played.map((p, i) => i < played.length - 4 ? "" : `<button data-h="${i}" style="--c:${p.c}">${esc(p.name.slice(0, 6))}</button>`).join("");
  const po = g.players[op], pm = g.players[me];
  $("oppAp").innerHTML = `<b>${po.ap}</b><small>/${po.apMax}</small>`;
  $("oppName").textContent = `${SIDE[op]}${isCpu(op) ? "(CPU)" : ""}`;
  $("oppHand").innerHTML = `<small>手札</small>${po.hand.length}/${handLimit(g, op)}`;
  $("oppDeck").innerHTML = `<small>山札</small>${po.deck.length}`;
  $("oppAv").textContent = SIDE[op];
  let us = "";
  for (let s = 0; s < 4; s++) us += unitHtml(me * 4 + s, true, burstable) + unitHtml(op * 4 + s, false, burstable);
  $("units").innerHTML = us;
  $("ap").innerHTML = `<b>${pm.ap}</b><small>/${pm.apMax}</small>`;
  $("meAv").textContent = SIDE[me];
  $("meName").textContent = `${SIDE[me]}${isCpu(me) ? "(CPU)" : ""}`;
  $("meHand").innerHTML = `<small>手札</small>${pm.hand.length}/${handLimit(g, me)}`;
  $("meDeck").innerHTML = `<small>山札</small>${pm.deck.length}`;
  $("turnInfo").textContent = `ターン${g.turn}`;
  const n = pm.hand.length;
  $("hand").innerHTML = g.phase === 1 ? "" : pm.hand.map((c, i) => {
    const p = handPos(i, n);
    const cls = (playable.has(i) ? "" : " no") + (locked(c.owner) ? " lock" : "") + (fresh.has(c.uid) ? " new" : "");
    return face(c.defId, c.owner, costOf(me, i), cls, `data-i="${i}"`, `left:${p.left}px;top:${p.top}px;transform:rotate(${p.rot}deg)`, tagsOf(me, i));
  }).join("");
  ($("end") as HTMLButtonElement).disabled = !human || !!g.pending;
  // 選択のモーダル(山札から選ぶ等/選択肢つきのカード)
  const pick = $("pick");
  let ov = "";
  pick.classList.toggle("pk", !!(g.pending && human));
  if (g.pending && human) { // 実機と同じ:タップで選ぶ(金枠)→「確認」で決める/「カードを隠す」で盤面を見る/長押しで状態説明
    const pd = g.pending;
    const title = pd.kind === "pickCopyToDeck" ? "カードを1枚選択して山札に追加" : "カードを1枚選択して手札に追加";
    ov = `<h3 class="mc">${title}</h3><div class="pkrow">${acts.map((a) => {
      const idx = aIndex(a), id = pd.options[idx], d = CARDS[id];
      const owner = pd.deckCards?.[idx]?.owner ?? (d.kind === "keyOrder" ? -1 : pd.sourceUnit); // engine の resolvePending と同じ持ち主(使ったキャラのカードとして手札に入る)
      const cost = d.cost === "null" ? "" : d.cost === "x" ? "X" : String(pd.costZero ? 0 : d.cost);
      return face(id, owner, cost, "", `data-a="${a}" data-id="${id}"`);
    }).join("")}</div><button class="btn mc" id="pickOk">確 認</button><button id="pickHide"><span></span><i></i></button>`; // 金枠・確認・隠すの状態は syncPick だけで付ける
  } else if (human && choiceOpen && needsChoice()) {
    const d = CARDS[g.players[g.active].hand[sel!].defId];
    ov = `<div class="win"><h3 class="mc">${esc(d.name)}:どちらを使う?</h3><div class="opts">${[...new Set(selActs(acts).map(aChoice))].map((c) => `<button class="optc" data-c="${c}"><b>${esc(d.choiceLabels![c])}</b></button>`).join("")}</div><button class="btn" id="cancel">やめる</button></div>`;
  }
  pick.innerHTML = ov;
  pick.hidden = !ov;
  if (g.pending && human) syncPick(); else { pick.classList.remove("hid"); hideTip(); }
  $("log").innerHTML = `<li><button id="logClose" class="btn">閉じる</button></li>` + (RP
    ? g.log!.map((_, i) => i).reverse().map((i) => rpLine(i, i >= (rpMark[rpMark.length - 1] ?? 0))).join("")
    : log.slice(0, 200).map((l) => `<li>${esc(l)}</li>`).join(""));
  rpRender();
  syncSel();
  cpuTick();
}

function unitInfo(u: number): string {
  const f = gu(g, u, U.FateDefId), sts = statusPlain(u);
  return `<b class="mc">${esc(unitName(u))}</b><span>${esc(charOf(u).attr)}・ライフ ${gu(g, u, U.Hp)}/${gu(g, u, U.MaxHp)}・狂気 ${gu(g, u, U.Madness)}${sts ? "・" + esc(sts) : ""}</span>`
    + `<span>${f ? `運命の札「${esc(CARDS[f].name)}」${esc(textOf(f))}/` : ""}狂気解放:${esc(burstText(u))}</span>`;
}

// ---------- クリック(ボタン・キャラ・空いている所) ----------
document.addEventListener("click", (e) => {
  if (swallowAt && Date.now() - swallowAt < 350) { swallowAt = 0; return; } // 手札を離した直後の合成 click を1回だけ無視
  swallowAt = 0;
  const el = (e.target as HTMLElement).closest("button, .unit, #stage") as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled) return;
  const id = el.id;
  if (id === "gear") { $("menu").hidden = false; hideTip(); clearTimeout(cpuTimer); return; }
  if (id === "close") { $("menu").hidden = true; viewSide = wantSide(); return render(); } // 自分/CPU を切り替えたら左の側も合わせる
  if (id === "new") return start();
  if (id === "undo") return undo();
  if (id === "logBtn") { $("log").hidden = false; return; }
  if (id === "logClose") { $("log").hidden = true; return; }
  if (el.dataset.h !== undefined) { const p = played[Number(el.dataset.h)]; return showNote(`<b class="mc">${esc(p.name)}</b><span>${esc(p.text)}</span>`, 3500); }
  if (el.dataset.m !== undefined) { mullMask ^= 1 << Number(el.dataset.m); return renderMulligan(); }
  if (id === "mullOk") return act(pack(AK.Mulligan, mullMask));
  if (el.dataset.i !== undefined) { if (e.detail === 0) keyCard(Number(el.dataset.i)); return; } // 指・マウスは pointer で処理
  if (id === "rpAuto") return rpAuto(!$("rpAuto").classList.contains("on"));
  if (id !== "rpAuto" && id.startsWith("rp")) rpAuto(false);
  if (id === "rpNext") return rpNext();
  if (id === "rpPrev") return rpLoad(rpGame, rpK - 1);
  if (id === "rpTurn") return rpNextTurn();
  if (id === "rpBack") return rpPrevTurn();
  if (id === "rpLoad") { $("menu").hidden = true; return rpLoad(Number(($("rpGame") as HTMLSelectElement).value), 0); }
  if (!canAct()) { if (el.dataset.u !== undefined) showNote(unitInfo(Number(el.dataset.u)), 4000, true); return; }
  if (id === "end") return act(legalActions(g).find((a) => aKind(a) === AK.EndTurn)!);
  if (id === "cancel") { clearSel(); return render(); }
  if (el.dataset.a) { // 選ぶだけ(金枠)。横に状態説明(実機と同じ)。選んだカードをもう一度タップすると説明だけ閉じる
    const a = Number(el.dataset.a);
    if (pickSel === a && !$("tip").hidden) { hideTip(); return; }
    pickSel = a; return syncPick();
  }
  if (id === "pickOk") { if (pickSel !== null && legalActions(g).includes(pickSel)) act(pickSel); return; }
  if (id === "pickHide") { pickHidden = !pickHidden; return syncPick(); }
  if (el.dataset.c) {
    selChoice = Number(el.dataset.c); choiceOpen = false;
    const dt = dropTarget; dropTarget = -1;
    const cand = selActs();
    if (dt >= 0) { const a = cand.find((x) => aTarget(x) === dt); if (a !== undefined) return act(a); }
    const a = readyNoTarget(cand);
    return a !== null ? act(a) : render();
  }
  if (g.pending) { // 選択のモーダル中:キャラは見るだけ、背景のタップは状態説明を閉じる
    if (el.dataset.u !== undefined) showNote(unitInfo(Number(el.dataset.u)), 4000);
    else if (!pickHidden) hideTip();
    return;
  }
  if (el.dataset.u !== undefined) {
    const u = Number(el.dataset.u);
    if (sel !== null && el.classList.contains("tgt")) {
      const as = selActs().filter((x) => aTarget(x) === u);
      if (as.length === 1) return act(as[0]);
      if (as.length > 1) { dropTarget = u; choiceOpen = true; return render(); } // 選択肢を選んだら、この対象に使う
    }
    if (sel === -1 - u) { const a = readyNoTarget(selActs()); if (a !== null) return act(a); clearSel(); return syncSel(); }
    if (el.classList.contains("bst") && sel !== -1 - u) { sel = -1 - u; selChoice = null; return syncSel(); }
    if (sel !== null) { clearSel(); return syncSel(); }
    return showNote(unitInfo(u), 4000);
  }
  if (sel !== null) { clearSel(); syncSel(); } // 空いている所のタップでやめる
});

/** キーボードで手札を押した時(Enter・Space) */
function keyCard(i: number) {
  if (!usableCard(i)) return;
  if (sel === i) return tapAgain();
  sel = i; selChoice = null; armed = false; syncSel();
}
/** 選んでいるカードをもう一度押した:対象なしは使う/選択肢つきはモーダル/対象ありはやめる */
function tapAgain() {
  const a = readyNoTarget(selActs());
  if (a !== null) return act(a);
  if (needsChoice() && selActs().some((x) => aTarget(x) < 0)) { choiceOpen = true; return render(); } // 対象なしの選択肢がある時だけ
  clearSel(); syncSel();
}

// ---------- 押す・ドラッグ(手札) ----------
let drag: { id: number; i: number; x0: number; y0: number; moved: boolean; wasSel: boolean } | null = null;
/** 押している間の大きいカード/ドラッグ中のカード(1つの要素をクラスで切り替える) */
function floatCard(i: number, big: boolean) {
  const c = g.players[viewSide].hand[i];
  const f = $("float");
  f.className = big ? "big" : "drag";
  f.innerHTML = face(c.defId, c.owner, costOf(viewSide, i), "", "", "", big ? tagsOf(viewSide, i) : "");
  f.hidden = false;
}
function placeFloat(sx: number, sy: number, big: boolean) {
  const f = $("float");
  if (big) { f.style.left = `${Math.max(10, Math.min(W - 350, sx - 170))}px`; f.style.top = `${HAND_TOP - 560}px`; }
  else { f.style.left = `${sx - CARD_W / 2}px`; f.style.top = `${sy - CARD_H - 24}px`; } // 0.85 倍は下端基準なので、下端が指の 24px 上
}
document.addEventListener("pointerdown", (e) => {
  if (e.isPrimary) swallowAt = 0; // 新しく押した:この後の click は本物
  if (!e.isPrimary || drag) return;
  const el = (e.target as HTMLElement).closest("#hand .card[data-i]") as HTMLElement | null;
  if (!el || !g || g.phase === 1 || (!$("pick").hidden && !pickHidden)) return; // カードを隠して盤面を見ている間は手札を押して読める
  const i = Number(el.dataset.i);
  try { $("stage").setPointerCapture(e.pointerId); } catch { /* 取れなくても動く */ }
  const usable = usableCard(i);
  const wasSel = sel === i;
  if (usable && !wasSel) { sel = i; selChoice = null; dropTarget = -1; choiceOpen = false; armed = false; } // 別のカードを選んだ:止めていたカードは手札に戻す
  if (!usable) peek = i; // 使えないカード・相手の番:押している間だけ読む(選ばない・光らせない。止めていたカードは離すと戻る)
  syncSel(); // DOM は作り直さない
  drag = { id: e.pointerId, i, x0: e.clientX, y0: e.clientY, moved: false, wasSel };
  clearTimeout(tipTimer);
  if (armed && wasSel) return; // 真ん中で止めているカードの元(薄い手札)を押した:大きいカードを出さない(タップでやめる時にちらつかない)
  const [sx, sy] = toStage(e.clientX, e.clientY);
  floatCard(i, true);
  placeFloat(sx, sy, true); // 押している間は大きいカード(実機と同じ)
  const f = $("float"), defId = g.players[viewSide].hand[i].defId;
  tipTimer = setTimeout(() => showTip(textOf(defId), parseFloat(f.style.left), 340, HAND_TOP - 560), 600) as unknown as number; // 押し続けると状態説明
});
document.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id || peek !== null) return; // 読んでいるだけのカードはドラッグしない
  if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 10) return;
  const [sx, sy] = toStage(e.clientX, e.clientY);
  if (!drag.moved) {
    drag.moved = true;
    clearTimeout(tipTimer); hideTip();
    floatCard(drag.i, false);
    document.querySelector(`#hand .card[data-i="${drag.i}"]`)?.classList.add("drag");
  }
  placeFloat(sx, sy, false);
  $("float").classList.toggle("ready", sy < PLAY_LINE); // 今離せば使う(対象なし)/真ん中で止まる(対象あり)
});
function endDrag(e: PointerEvent, cancel: boolean) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  swallowAt = Date.now();
  clearTimeout(tipTimer); hideTip(); // #float の表示・非表示は、この後の syncSel / render が決める
  if (peek !== null) { peek = null; return syncSel(); } // 読んでいただけ:離すと閉じる(止めていたカードは真ん中に戻る)
  if (!d.moved) { // タップ
    if (cancel) { clearSel(); return syncSel(); }
    if (d.wasSel) return tapAgain();
    return syncSel();
  }
  if (cancel) { clearSel(); return syncSel(); }
  const sy = toStage(e.clientX, e.clientY)[1];
  if (sy < PLAY_LINE) { // 盤面まで上げて離した
    const cand = selActs();
    const a = readyNoTarget(cand);
    if (a !== null) return act(a); // 対象なし:使う
    if (cand.some((x) => aTarget(x) < 0) && needsChoice()) { choiceOpen = true; return render(); } // 対象なしの選択肢がある:選択のモーダル
    if (cand.some((x) => aTarget(x) >= 0)) { armed = true; return syncSel(); } // 対象あり:真ん中で止めて、キャラをタップして選ぶ
  }
  clearSel(); syncSel(); // 手札へ戻した:やめる
}
document.addEventListener("pointerup", (e) => endDrag(e, false));
document.addEventListener("pointercancel", (e) => endDrag(e, true));

function setup() {
  if (RP) {
    document.body.classList.add("rp");
    $("rpGame").innerHTML = RP.map((r, i) => `<option value="${i}">試合${i + 1}:A ${esc(r.meta.teams[0].chars.join("・"))} 対 B ${esc(r.meta.teams[1].chars.join("・"))}(${r.meta.winner === 2 ? "引き分け" : SIDE[r.meta.winner] + "の勝ち"}・${r.meta.turns}ターン)</option>`).join("");
    addEventListener("keydown", (e) => { if (e.key === "ArrowRight") rpNext(); else if (e.key === "ArrowLeft" && rpK > 0) rpLoad(rpGame, rpK - 1); });
  }
  const opts = PROTO_TEAMS.map((t, i) => `<option value="${i}">編成${i + 1}:${esc(t.chars.join("・"))}</option>`).join("") + `<option value="r">ランダム(登録済みの全キャラから)</option>`;
  $("teamA").innerHTML = opts;
  $("teamB").innerHTML = opts;
  ($("teamB") as HTMLSelectElement).value = "1";
  ($("ctlB") as HTMLSelectElement).value = "c";
  start();
}
setup();
