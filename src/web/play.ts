// 確認用の対戦ページ。配置は実機の戦闘画面(Android 16:9 のステージ 1920×1080。大きさは実機のまま)、見た目はシンプル。
// 縦持ちではステージを90度回して横画面にする(artifact のタブが上に出るので、縦のまま表示して中身だけ横にする)。
// 操作は実機に合わせる(Neon B0 のレビューを反映):
//  手札を押す → 指の上に効果文入りの大きいカード(使えないカードも読める)、使うキャラの足元が光り、対象に黄色い輪
//  そのまま動かす → カードが指に付いてくる → 対象の上で離すと使う/対象なしは手札より上で離すと使う/それ以外で離すとキャンセル
//  離さずにタップ → 選んだまま。対象の輪をタップで使う/対象なしはもう一度タップ/空いている所のタップでキャンセル
//  「解放」が光っているキャラをタップ → 狂気解放を選ぶ(対象なしはもう一度タップ)
import {
  newGame, legalActions, step, cloneGame, gu, gs, alive, effCost, handLimit, U, CARDS, CHAR_LIST,
  aKind, aIndex, aTarget, aChoice, AK, pack, type GameState, type Action, type Team, type Side,
} from "../engine/index.ts";
import { STATUS, Kind } from "../engine/rules/statusTable.ts";
import { PROTO_TEAMS, randomTeam } from "../verify/teams.ts";
import { CARD_TEXT, BURST_TEXT, STATUS_LABEL } from "./texts.ts";
import { attrIcon, fateArt, ATTR } from "./art.ts";
import { beamMove } from "../ai/beam.ts";

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const SIDE = ["A", "B"];
const W = 1920;
// 覚醒体の位置(slot0=前列)。実機の 2340 幅の位置から中央寄せで -210。x は中心、y はプレートの中心
const X_ME = [758, 570, 380, 188], Y_ME = [632, 640, 648, 655];
const X_OP = [1163, 1353, 1542, 1733], Y_OP = [632, 640, 648, 656];
const HAND_TOP = 812, HAND_W = 1300, CARD_W = 232, CARD_H = 350;
const HIT_R = 140; // ドラッグ中のカードの中心と黄色い輪の中心の距離がこれ以内なら、その対象に当たる

let g: GameState;
let history: GameState[] = [];
let log: string[] = [];
let sel: number | null = null; // 手札の index、または -1-u(狂気解放)
let selChoice: number | null = null;
let dropTarget = -1; // 選択肢つきカードを対象にドロップした時の対象(選択肢のモーダルの後で使う)
let pops: { u: number; text: string; cls: string }[] = [];
let played: { name: string; text: string; c: string }[] = [];
let note = "", noteUntil = 0, holdUntil = 0; // インフォバー(上)に一時的に出す物。hold 中は CPU を待たせる
let viewSide: Side = 0; // 左(手前)に出している側
let cpuTimer = 0, turnTimer = 0, noteTimer = 0, randTimer = 0, flipTimer = 0;
let mullMask = 0;
let choiceOpen = false; // 選択肢つきカードの選択のモーダルを出しているか(使う時だけ開く)
let pickOpenedAt = 0; // 選択のモーダルが開いた時刻(直後の .optc への合成 click を無視)
let swallowAt = 0; // 手札の pointerup の時刻(直後の合成 click を1回だけ無視)
let view = { s: 1, rot: false };

const isCpu = (s: number) => (($(s === 0 ? "ctlA" : "ctlB") as HTMLSelectElement).value === "c");
const humans = () => [0, 1].filter((s) => !isCpu(s)) as Side[];
/** 左に出すべき側:片方だけ人ならその人、両方人なら番の側、両方 CPU なら A */
function wantSide(): Side { const h = humans(); return h.length === 1 ? h[0] : h.length === 0 ? 0 : g.active; }
const canAct = () => g.winner === -1 && g.phase === 0 && !isCpu(g.active) && g.active === viewSide;
const charOf = (u: number) => CHAR_LIST[g.charIds[u]];
const unitName = (u: number) => `${SIDE[u >> 2]}・${charOf(u).name}`;
const textOf = (defId: number) => CARD_TEXT[CARDS[defId].key] ?? CARDS[defId].text ?? "";
const burstText = (u: number) => { const ch = charOf(u); return BURST_TEXT[ch.key] ?? ch.burst?.text ?? ""; };
const colorOf = (defId: number, owner: number) => CARDS[defId].kind === "fate" ? "#6a4f9a" : owner >= 0 ? ATTR[charOf(owner).attr] ?? "#777" : "#7a6634";

function cpuTick() {
  clearTimeout(cpuTimer);
  if (!g || g.winner !== -1 || !isCpu(g.active) || !$("menu").hidden) return;
  const wait = Math.max(800, holdUntil - Date.now()); // キャラの詳細を見ている間は待つ
  cpuTimer = setTimeout(() => {
    if (g.winner !== -1 || !isCpu(g.active)) return;
    if (Date.now() < holdUntil) return cpuTick();
    act(beamMove(g, { width: 16 }));
  }, wait) as unknown as number;
}

// ---------- 画面の大きさ(縦持ちはステージを90度回す) ----------
function fit() {
  const st = $("stage"), w = innerWidth, h = innerHeight;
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
function onResize() { fit(); if (drag) { drag = null; $("ghost").hidden = true; $("preview").hidden = true; clearSel(); render(); } } // ドラッグ中に大きさが変わったらキャンセル
addEventListener("resize", onResize);
visualViewport?.addEventListener("resize", onResize);

// ---------- 対戦 ----------
function teamOf(v: string): Team { return v === "r" ? randomTeam((Date.now() ^ (Math.random() * 1e9)) >>> 0) : PROTO_TEAMS[Number(v)]; }
function start() {
  const first = ($("first") as HTMLSelectElement).value;
  const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  g = newGame([teamOf(($("teamA") as HTMLSelectElement).value), teamOf(($("teamB") as HTMLSelectElement).value)], seed, first === "r" ? undefined : (Number(first) as Side));
  history = [];
  log = [`対戦開始。先攻は ${SIDE[g.firstSide]}(後攻に「後の先」)`];
  clearSel(); pops = []; played = []; note = ""; holdUntil = 0; mullMask = 0;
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
    if (text.includes("ランダム")) { $("random").classList.add("on"); clearTimeout(randTimer); randTimer = setTimeout(() => $("random").classList.remove("on"), 1000) as unknown as number; }
  }
  const before: number[] = [];
  for (let u = 0; u < 8; u++) before.push(gu(g, u, U.Hp), gu(g, u, U.Shield), gu(g, u, U.Alive), gu(g, u, U.Madness));
  const phaseBefore = g.phase, turnBefore = g.turn;
  history.push(cloneGame(g));
  if (history.length > 300) history.shift();
  step(g, a);
  pops = [];
  const ch: string[] = [];
  for (let u = 0; u < 8; u++) {
    const dh = gu(g, u, U.Hp) - before[u * 4], ds = gu(g, u, U.Shield) - before[u * 4 + 1], dm = gu(g, u, U.Madness) - before[u * 4 + 3];
    const died = before[u * 4 + 2] === 1 && !alive(g, u), rev = before[u * 4 + 2] === 0 && alive(g, u);
    const parts: string[] = [];
    if (dh) { parts.push(`ライフ${dh > 0 ? "+" : ""}${dh}`); pops.push({ u, text: (dh > 0 ? "+" : "") + dh, cls: dh > 0 ? "heal" : "dmg" }); }
    if (ds) { parts.push(`シールド${ds > 0 ? "+" : ""}${ds}`); if (!dh) pops.push({ u, text: (ds > 0 ? "+" : "") + ds, cls: "sh" }); }
    if (dm > 0 && alive(g, u) && !dh && !ds) pops.push({ u, text: `+${dm}`, cls: "md" });
    if (died) { parts.push("撃破"); pops.push({ u, text: "撃破", cls: "ko" }); }
    if (rev) parts.push("復活");
    if (parts.length) ch.push(`${unitName(u)} ${parts.join(" ")}`);
  }
  log.unshift(line + (ch.length ? `:${ch.join("、")}` : ""));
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
    else flipTimer = setTimeout(() => { viewSide = wantSide(); pops = []; render(); }, 800) as unknown as number;
  }
  render();
  pops = []; // ダメージ表示は1回だけ(他の再描画で出し直さない)
}

function undo() {
  // 片方だけ人の時は、自分が操作できる局面まで戻す(戻した直後に CPU が動き直さないように)
  do {
    const prev = history.pop();
    if (!prev) break;
    g = prev;
  } while (history.length && humans().length === 1 && (isCpu(g.active) || g.phase === 1 && isCpu(g.active)));
  log.unshift("(戻した)");
  clearSel(); pops = []; note = "";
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
function clearSel() { sel = null; selChoice = null; dropTarget = -1; choiceOpen = false; }
const selUsable = () => sel !== null && selActs().length > 0;

/** 今の選択で黄色い輪を出す対象と、光らせるキャラ */
function selView(acts = legalActions(g)) {
  const human = canAct();
  const targets = new Set<number>();
  if (human) for (const a of selActs(acts)) if (aTarget(a) >= 0) targets.add(aTarget(a));
  const actor = sel === null || !human ? -1 : sel >= 0 ? g.players[g.active].hand[sel]?.owner ?? -1 : -1 - sel;
  return { targets, actor };
}
/** DOM を作り直さず、選択の見た目(手札の .sel・キャラの .tgt/.actor・効果文)だけ変える。押した指の起点の要素を消さない */
function syncSel() {
  const { targets, actor } = selView();
  const human = canAct(), n = g.players[viewSide].hand.length;
  for (const el of document.querySelectorAll<HTMLElement>("#hand .card[data-i]")) {
    const i = Number(el.dataset.i), p = handPos(i, n), on = sel === i && human;
    el.classList.toggle("sel", on);
    el.style.top = `${p.top - (on ? 30 : 0)}px`;
  }
  for (const el of document.querySelectorAll<HTMLElement>(".unit[data-u]")) {
    const u = Number(el.dataset.u);
    el.classList.toggle("tgt", targets.has(u));
    el.classList.toggle("actor", u === actor);
    el.classList.remove("hov");
  }
  renderBanner();
}

// ---------- 描画 ----------
function statusChips(u: number, full: boolean): string {
  let r = "";
  const sh = gu(g, u, U.Shield);
  if (sh) r += `<span class="st s">シールド${sh}</span>`;
  for (let s = 0; s < STATUS_LABEL.length; s++) {
    const v = gs(g, u, s), lab = STATUS_LABEL[s];
    if (!v || !lab || /^ロータン/.test(lab)) continue;
    const k = STATUS[s]?.kind;
    const cls = k === Kind.Buff ? "b" : k === Kind.Debuff ? "d" : "o";
    r += `<span class="st ${cls}">${esc(full ? lab : lab.slice(0, 2))}${v > 1 ? v : ""}</span>`;
  }
  return r;
}
/** 名前を途中で割らない大きさ(・で改行してよい) */
function nameHtml(name: string): string {
  const parts = name.split("・");
  const longest = Math.max(...parts.map((p) => p.length));
  const fs = longest >= 5 ? 24 : longest >= 4 ? 28 : 30;
  return `<span style="font-size:${fs}px">${parts.map(esc).join("・<br>")}</span>`;
}

function unitHtml(u: number, left: boolean, targets: Set<number>, burstable: Set<number>, actor: number): string {
  const ch = charOf(u), slot = u & 3;
  const x = (left ? X_ME : X_OP)[slot] - 100, y = (left ? Y_ME : Y_OP)[slot] - 262;
  const hp = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp), md = gu(g, u, U.Madness), f = gu(g, u, U.FateDefId);
  const cls = ["unit", left ? "" : "en", alive(g, u) ? "" : "dead", targets.has(u) ? "tgt" : "", u === actor ? "actor" : "",
    alive(g, u) && md >= 100 ? "full" : "", burstable.has(u) ? "bst" : ""].filter(Boolean).join(" ");
  const pop = pops.filter((p) => p.u === u).map((p) => `<div class="pop ${p.cls}">${esc(p.text)}</div>`).join("");
  return `<div class="${cls}" data-u="${u}" style="left:${x}px;top:${y}px">
    <div class="fig" style="--ac:${ATTR[ch.attr] ?? "#777"}">${nameHtml(ch.name)}</div>
    <div class="plate"><div class="bg"></div>${attrIcon(ch.attr).replace('class="attr"', 'class="att"')}
      <div class="hp"><i style="width:${(100 * hp) / mx}%"></i><b>${alive(g, u) ? hp : "死亡"}</b></div>
      <div class="md">${md >= 100 ? "" : `<i style="width:${md}%"></i>`}<b>${md >= 100 && alive(g, u) ? "解放" : md}</b></div>
      <div class="fate">${f ? fateArt(CARDS[f].name) : ""}</div></div>
    <div class="sts">${statusChips(u, false)}</div>${pop}</div>`;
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
  const pic = d.kind === "fate" ? fateArt(d.name) : esc(owner >= 0 ? charOf(owner).name : "キーオーダー");
  return `<button class="card${cls}" ${attrs} style="--ac:${colorOf(defId, owner)};${style}">
    <div class="top"><span class="cost mc">${cost}</span><span class="nm mc">${esc(d.name)}</span></div>
    <div class="pic">${pic}${tag ? `<span class="tag">${esc(tag)}</span>` : ""}</div>
    <div class="tx">${esc(textOf(defId))}</div></button>`;
}
function handPos(i: number, n: number) {
  const step = n > 1 ? Math.min(CARD_W + 8, (HAND_W - CARD_W) / (n - 1)) : 0;
  const left = (HAND_W - (step * (n - 1) + CARD_W)) / 2 + step * i;
  const m = i - (n - 1) / 2;
  return { left, top: m * m * 3, rot: n > 1 ? m * 2.2 : 0 };
}

function renderBanner() {
  const b = $("banner");
  let html = note && Date.now() < noteUntil ? note : "";
  if (!html && g.winner !== -1) html = `<b class="mc">${g.winner === 2 ? "引き分け" : `${SIDE[g.winner]} の勝ち`}</b><span>設定から新しい対戦</span>`;
  if (!html && g.phase === 0 && isCpu(g.active)) html = `<span>${SIDE[g.active]}(CPU)が考えています…</span>`;
  if (!html && sel !== null && canAct()) {
    const me = g.active;
    let head: string, body: string;
    if (sel >= 0) { const c = g.players[me].hand[sel], d = CARDS[c.defId]; head = d.name + (selChoice !== null && d.choiceLabels ? `(${d.choiceLabels[selChoice]})` : ""); body = textOf(c.defId); }
    else {
      const u = -1 - sel, sts = statusChips(u, true).replace(/<\/span>/g, " ").replace(/<[^>]+>/g, "").trim();
      head = `${charOf(u).name} の狂気解放`;
      body = `${burstText(u)}(今:ライフ ${gu(g, u, U.Hp)}/${gu(g, u, U.MaxHp)}・シールド ${gu(g, u, U.Shield)}${sts ? "・" + sts : ""})`;
    }
    const cand = selActs();
    const hint = !cand.length ? "今は使えません" : cand.some((a) => aTarget(a) >= 0) ? "黄色い輪の対象をタップ(もう一度カードをタップでやめる)" : sel >= 0 ? "もう一度タップか上へドラッグで使う" : "もう一度タップで解放";
    html = `<b class="mc">${esc(head)}</b><span>${esc(body)}</span><em>${hint}</em>`;
  }
  b.innerHTML = html;
  b.classList.toggle("on", !!html);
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

function render() {
  fit();
  renderMulligan();
  const me = viewSide, op = (me ^ 1) as Side;
  const acts = legalActions(g);
  const human = canAct();
  const cand = human ? selActs(acts) : [];
  const { targets, actor } = selView(acts);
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
  for (let s = 0; s < 4; s++) us += unitHtml(me * 4 + s, true, targets, burstable, actor) + unitHtml(op * 4 + s, false, targets, burstable, actor);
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
    const on = sel === i && human;
    const cls = (human && !g.pending && playable.has(i) ? "" : " no") + (on ? " sel" : "");
    return face(c.defId, c.owner, costOf(me, i), cls, `data-i="${i}"`, `left:${p.left}px;top:${p.top - (on ? 30 : 0)}px;transform:rotate(${p.rot}deg)`, tagsOf(me, i));
  }).join("");
  ($("end") as HTMLButtonElement).disabled = !human || !!g.pending;
  renderBanner();
  // 選択のモーダル(山札から選ぶ等/選択肢つきのカード)
  const pick = $("pick");
  let ov = "";
  if (g.pending && human) {
    ov = `<div class="win"><h3 class="mc">カードを1枚選択</h3><div class="opts">${acts.map((a) => {
      const id = g.pending!.options[aIndex(a)], d = CARDS[id];
      return `<button class="optc" data-a="${a}">${d.kind === "fate" ? fateArt(d.name) : ""}<b class="mc">${esc(d.name)}</b><p>${esc(textOf(id))}</p></button>`;
    }).join("")}</div></div>`;
  } else if (human && choiceOpen && needsChoice()) {
    const d = CARDS[g.players[g.active].hand[sel!].defId];
    ov = `<div class="win"><h3 class="mc">${esc(d.name)}:どちらを使う?</h3><div class="opts">${[...new Set(cand.map(aChoice))].map((c) => `<button class="optc" data-c="${c}"><b>${esc(d.choiceLabels![c])}</b></button>`).join("")}</div><button class="btn" id="cancel">やめる</button></div>`;
  }
  if (ov && pick.hidden) pickOpenedAt = Date.now();
  pick.innerHTML = ov;
  pick.hidden = !ov;
  $("log").innerHTML = `<li><button id="logClose" class="btn">閉じる</button></li>` + log.slice(0, 200).map((l) => `<li>${esc(l)}</li>`).join("");
  cpuTick();
}

function unitInfo(u: number): string {
  const f = gu(g, u, U.FateDefId);
  const sts = statusChips(u, true).replace(/<\/span>/g, " ").replace(/<[^>]+>/g, "");
  return `<b class="mc">${esc(unitName(u))}</b><span>${esc(charOf(u).attr)}・ライフ ${gu(g, u, U.Hp)}/${gu(g, u, U.MaxHp)}・狂気 ${gu(g, u, U.Madness)}${sts ? "・" + esc(sts) : ""}</span>`
    + `<span>${f ? `運命の札「${esc(CARDS[f].name)}」${esc(textOf(f))}/` : ""}狂気解放:${esc(burstText(u))}</span>`;
}

// ---------- クリック(ボタン・キャラ・空いている所) ----------
document.addEventListener("click", (e) => {
  if (swallowAt && Date.now() - swallowAt < 350) { swallowAt = 0; return; } // 手札を離した直後の合成 click を1回だけ無視
  swallowAt = 0;
  if ((e.target as HTMLElement).closest(".optc") && Date.now() - pickOpenedAt < 250) return; // モーダルが開いた直後の誤爆
  const el = (e.target as HTMLElement).closest("button, .unit, #stage") as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled) return;
  const id = el.id;
  if (id === "gear") { $("menu").hidden = false; clearTimeout(cpuTimer); return; }
  if (id === "close") { $("menu").hidden = true; return render(); }
  if (id === "new") return start();
  if (id === "undo") return undo();
  if (id === "logBtn") { $("log").hidden = false; return; }
  if (id === "logClose") { $("log").hidden = true; return; }
  if (el.dataset.h !== undefined) { const p = played[Number(el.dataset.h)]; return showNote(`<b class="mc">${esc(p.name)}</b><span>${esc(p.text)}</span>`, 3500); }
  if (el.dataset.m !== undefined) { mullMask ^= 1 << Number(el.dataset.m); return renderMulligan(); }
  if (id === "mullOk") return act(pack(AK.Mulligan, mullMask));
  if (el.dataset.i !== undefined) { if (e.detail === 0) keyCard(Number(el.dataset.i)); return; } // 指・マウスは pointer で処理
  if (!canAct()) { if (el.dataset.u !== undefined) showNote(unitInfo(Number(el.dataset.u)), 4000, true); return; }
  if (id === "end") return act(legalActions(g).find((a) => aKind(a) === AK.EndTurn)!);
  if (id === "cancel") { clearSel(); return render(); }
  if (el.dataset.a) return act(Number(el.dataset.a));
  if (el.dataset.c) {
    selChoice = Number(el.dataset.c); choiceOpen = false;
    const cand = selActs();
    if (dropTarget >= 0) { const a = cand.find((x) => aTarget(x) === dropTarget); if (a !== undefined) return act(a); }
    const a = readyNoTarget(cand);
    return a !== null ? act(a) : render();
  }
  if (el.dataset.u !== undefined) {
    const u = Number(el.dataset.u);
    if (sel !== null && el.classList.contains("tgt")) {
      const as = selActs().filter((x) => aTarget(x) === u);
      if (as.length === 1) return act(as[0]);
      if (as.length > 1) { dropTarget = u; choiceOpen = true; return render(); } // 選択肢を選んだら、この対象に使う
    }
    if (sel === -1 - u) { const a = readyNoTarget(selActs()); if (a !== null) return act(a); clearSel(); return render(); }
    if (el.classList.contains("bst") && sel !== -1 - u) { sel = -1 - u; selChoice = null; return render(); }
    if (sel !== null) { clearSel(); return render(); }
    return showNote(unitInfo(u), 4000);
  }
  if (sel !== null) { clearSel(); render(); } // 空いている所のタップでキャンセル
});

/** キーボードで手札を押した時(Enter・Space) */
function keyCard(i: number) {
  if (!canAct() || g.pending) return;
  if (sel === i) return tapAgain();
  sel = i; selChoice = null; render();
}

// ---------- 押す・ドラッグ(手札) ----------
/** 選んでいるカードをもう一度押した:対象なしは使う/選択肢つきはモーダル/対象ありはやめる */
function tapAgain() {
  const cand = selActs();
  const a = readyNoTarget(cand);
  if (a !== null) return act(a);
  if (cand.length && !cand.some((x) => aTarget(x) >= 0) && needsChoice()) { choiceOpen = true; return render(); }
  clearSel(); render();
}
let drag: { id: number; i: number; x0: number; y0: number; moved: boolean; wasSel: boolean; targets: number[] } | null = null;
/** 対象の黄色い輪の中心(ステージの座標) */
function ringCenter(u: number): [number, number] {
  const left = (u >> 2) === viewSide, slot = u & 3;
  return [(left ? X_ME : X_OP)[slot], (left ? Y_ME : Y_OP)[slot] - 118];
}
/** ドラッグ中のカード(指の少し上)の中心に一番近い対象。見た目と当たり判定を合わせる */
function hitTarget(sx: number, sy: number, targets: number[]): number {
  const cx = sx, cy = sy - 24 - CARD_H / 2;
  let best = -1, bd = HIT_R;
  for (const u of targets) { const [x, y] = ringCenter(u); const d = Math.hypot(x - cx, y - cy); if (d <= bd) { bd = d; best = u; } }
  return best;
}
function showPreview(i: number, sx: number) {
  const side = g.active, c = g.players[side].hand[i];
  const p = $("preview");
  p.innerHTML = face(c.defId, c.owner, costOf(side, i), selUsable() ? "" : " no", "", "", tagsOf(side, i));
  p.style.left = `${Math.max(10, Math.min(W - 350, sx - 170))}px`;
  p.style.top = `${HAND_TOP - 560}px`;
  p.hidden = false;
}
document.addEventListener("pointerdown", (e) => {
  if (e.isPrimary) swallowAt = 0; // 新しく押した:この後の click は本物
  if (!e.isPrimary || drag) return;
  const el = (e.target as HTMLElement).closest("#hand .card[data-i]") as HTMLElement | null;
  if (!el || !g || !canAct() || g.pending) return;
  const i = Number(el.dataset.i);
  try { $("stage").setPointerCapture(e.pointerId); } catch { /* 取れなくても動く */ }
  const wasSel = sel === i;
  if (!wasSel) { sel = i; selChoice = null; dropTarget = -1; choiceOpen = false; syncSel(); } // DOM は作り直さない。使えないカードも効果文は出す
  drag = { id: e.pointerId, i, x0: e.clientX, y0: e.clientY, moved: false, wasSel, targets: [...selView().targets] };
  showPreview(i, toStage(e.clientX, e.clientY)[0]); // 押している間は大きいカード(実機と同じ)
});
document.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 10) return;
  const [sx, sy] = toStage(e.clientX, e.clientY);
  if (!drag.moved) {
    if (!selUsable()) return; // 使えないカードはドラッグしない(押している間だけ大きいカードで読める)
    drag.moved = true;
    $("preview").hidden = true;
    const side = g.active, c = g.players[side].hand[drag.i];
    $("ghost").innerHTML = face(c.defId, c.owner, costOf(side, drag.i));
    $("ghost").hidden = false;
    document.querySelector(`#hand .card[data-i="${drag.i}"]`)?.classList.add("drag");
  }
  const gh = $("ghost");
  gh.style.left = `${sx - CARD_W / 2}px`;
  gh.style.top = `${sy - CARD_H - 24}px`; // 指の少し上にカード(指先が見える)
  const t = hitTarget(sx, sy, drag.targets);
  for (const el of document.querySelectorAll<HTMLElement>(".unit[data-u]")) el.classList.toggle("hov", Number(el.dataset.u) === t);
});
function endDrag(e: PointerEvent, cancel: boolean) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  swallowAt = Date.now();
  for (const el of document.querySelectorAll(".unit.hov")) el.classList.remove("hov");
  $("preview").hidden = true;
  $("ghost").hidden = true;
  if (!d.moved) { // タップ
    if (cancel || !selUsable()) { clearSel(); return render(); } // 使えないカードは押している間だけ
    if (d.wasSel) return tapAgain();
    return render();
  }
  if (cancel) { clearSel(); return render(); }
  const [sx, sy] = toStage(e.clientX, e.clientY);
  const cand = selActs();
  const t = hitTarget(sx, sy, d.targets);
  if (t >= 0) {
    const as = cand.filter((a) => aTarget(a) === t);
    if (as.length === 1) return act(as[0]);
    if (as.length > 1) { dropTarget = t; choiceOpen = true; return render(); } // 選択肢を選んだら、この対象に使う
  }
  if (sy - 24 < HAND_TOP && !cand.some((x) => aTarget(x) >= 0)) { // カードが手札より上に出た所で離した
    const a = readyNoTarget(cand);
    if (a !== null) return act(a);
    if (needsChoice()) { choiceOpen = true; return render(); }
  }
  clearSel(); render(); // 手札へ戻した・対象の外で離した:キャンセル
}
document.addEventListener("pointerup", (e) => endDrag(e, false));
document.addEventListener("pointercancel", (e) => endDrag(e, true));

function setup() {
  const opts = PROTO_TEAMS.map((t, i) => `<option value="${i}">編成${i + 1}:${esc(t.chars.join("・"))}</option>`).join("") + `<option value="r">ランダム(登録済みの全キャラから)</option>`;
  $("teamA").innerHTML = opts;
  $("teamB").innerHTML = opts;
  ($("teamB") as HTMLSelectElement).value = "1";
  ($("ctlB") as HTMLSelectElement).value = "c";
  start();
}
setup();
