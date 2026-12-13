// 確認用の対戦ページ:実機の戦闘画面の配置に合わせた UI。敵も味方も自分で操作し、番の側を左に出す
import {
  newGame, legalActions, step, cloneGame, gu, gs, alive, effCost, handLimit, U, S, CARDS, CHAR_LIST,
  aKind, aIndex, aTarget, aChoice, AK, pack, type GameState, type Action, type Team, type Side,
} from "../engine/index.ts";
import { STATUS, Kind } from "../engine/rules/statusTable.ts";
import { PROTO_TEAMS } from "../verify/teams.ts";
import { CARD_TEXT, BURST_TEXT, STATUS_LABEL } from "./texts.ts";
import { attrIcon, fateArt, charSquare, ATTR } from "./art.ts";
import { beamMove } from "../ai/beam.ts";

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const SIDE_NAME = ["A", "B"];

let g: GameState;
let history: GameState[] = [];
let log: string[] = [];
let sel: number | null = null; // 手札の index、または -1-u(狂気解放)
let selChoice: number | null = null;
let pops: { u: number; text: string; cls: string }[] = [];
let cpuTimer = 0;
let mullMask = 0;
let view = { s: 1, rot: false };
let bannerTimer = 0, randomTimer = 0, turnTimer = 0;
const isCpu = (side: number) => (($(side === 0 ? "ctlA" : "ctlB") as HTMLSelectElement).value === "c");
function cpuTick() {
  clearTimeout(cpuTimer);
  if (!g || g.winner !== -1 || !isCpu(g.active) || !$("menu").hidden) return;
  cpuTimer = setTimeout(() => {
    if (g.winner !== -1 || !isCpu(g.active)) return;
    act(beamMove(g, { width: 16 }));
  }, 650) as unknown as number;
}

const charOf = (u: number) => CHAR_LIST[g.charIds[u]];
const unitName = (u: number) => `${SIDE_NAME[u >> 2]}・${charOf(u).name}`;
const textOf = (defId: number) => CARD_TEXT[CARDS[defId].key] ?? CARDS[defId].text ?? "";

// ---------- 画面の拡大縮小(縦持ちなら90度回す) ----------
function fit() {
  const st = $("stage");
  const w = innerWidth, h = innerHeight;
  if (h > w) {
    const s = Math.min(h / 2340, w / 1080);
    st.style.transform = `translate(-50%,-50%) rotate(90deg) scale(${s})`;
    view = { s, rot: true };
  } else {
    const s = Math.min(w / 2340, h / 1080);
    st.style.transform = `translate(-50%,-50%) scale(${s})`;
    view = { s, rot: false };
  }
}
addEventListener("resize", fit);

// ---------- 対戦 ----------
function start() {
  const a = Number(($("teamA") as HTMLSelectElement).value);
  const b = Number(($("teamB") as HTMLSelectElement).value);
  const first = ($("first") as HTMLSelectElement).value;
  const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  g = newGame([PROTO_TEAMS[a], PROTO_TEAMS[b]], seed, first === "r" ? undefined : (Number(first) as Side));
  history = [];
  log = [`対戦開始。先攻は ${SIDE_NAME[g.firstSide]}(後攻に「後の先」)`];
  sel = null; selChoice = null; pops = [];
  $("menu").hidden = true;
  render();
}

function describe(a: Action): string {
  const k = aKind(a);
  if (k === AK.Mulligan) { let n = 0; for (let m = aIndex(a); m; m >>= 1) n += m & 1; return `${SIDE_NAME[g.active]} がマリガン(${n}枚置き換え)`; }
  if (k === AK.EndTurn) return `${SIDE_NAME[g.active]} がターン終了`;
  if (k === AK.Pending) return `選択:${CARDS[g.pending!.options[aIndex(a)]].name}`;
  const t = aTarget(a);
  if (k === AK.Burst) return `${unitName(aIndex(a))} の狂気解放${t >= 0 ? " → " + unitName(t) : ""}`;
  const c = g.players[g.active].hand[aIndex(a)];
  const d = CARDS[c.defId];
  const ch = d.choiceLabels ? `(${d.choiceLabels[aChoice(a)]})` : "";
  const who = c.owner >= 0 ? unitName(c.owner) + " の " : `${SIDE_NAME[g.active]} が `;
  return `${who}「${d.name}」${ch}${t >= 0 ? " → " + unitName(t) : ""}`;
}

function bannerFor(a: Action): { name: string; text: string } | null {
  const k = aKind(a);
  if (k === AK.Burst) { const ch = charOf(aIndex(a)); return { name: `${ch.name} の狂気解放`, text: BURST_TEXT[ch.key] ?? ch.burst.text ?? "" }; }
  if (k === AK.PlayCard) { const c = g.players[g.active].hand[aIndex(a)]; return { name: CARDS[c.defId].name, text: textOf(c.defId) }; }
  return null;
}
function flash(id: string, html: string | null, ms: number, timer: number): number {
  const el = $(id);
  if (html !== null) el.innerHTML = html;
  el.classList.add("on");
  clearTimeout(timer);
  return setTimeout(() => el.classList.remove("on"), ms) as unknown as number;
}

function act(a: Action) {
  const line = describe(a);
  const bn = bannerFor(a);
  const before: number[] = [];
  const mdBefore: number[] = [];
  for (let u = 0; u < 8; u++) { before.push(gu(g, u, U.Hp), gu(g, u, U.Shield), gu(g, u, U.Alive)); mdBefore.push(gu(g, u, U.Madness)); }
  const phaseBefore = g.phase;
  history.push(cloneGame(g));
  if (history.length > 300) history.shift();
  const turnBefore = g.turn;
  step(g, a);
  pops = [];
  const ch: string[] = [];
  for (let u = 0; u < 8; u++) {
    const dh = gu(g, u, U.Hp) - before[u * 3], ds = gu(g, u, U.Shield) - before[u * 3 + 1];
    const died = before[u * 3 + 2] === 1 && !alive(g, u), rev = before[u * 3 + 2] === 0 && alive(g, u);
    const parts: string[] = [];
    if (dh) { parts.push(`ライフ${dh > 0 ? "+" : ""}${dh}`); pops.push({ u, text: (dh > 0 ? "+" : "") + dh, cls: dh > 0 ? "heal" : "dmg" }); }
    if (ds) { parts.push(`シールド${ds > 0 ? "+" : ""}${ds}`); if (!dh) pops.push({ u, text: (ds > 0 ? "+" : "") + ds, cls: "sh" }); }
    const dm = gu(g, u, U.Madness) - mdBefore[u];
    if (dm > 0 && alive(g, u) && !dh && !ds) pops.push({ u, text: `+${dm}`, cls: "md" });
    if (died) parts.push("撃破");
    if (rev) parts.push("復活");
    if (parts.length) ch.push(`${unitName(u)} ${parts.join(" ")}`);
  }
  log.unshift(line + (ch.length ? `:${ch.join("、")}` : ""));
  if (g.turn !== turnBefore) {
    log.unshift(`── ターン${g.turn}(${SIDE_NAME[g.active]} の番)`);
    turnTimer = flash("turnBanner", `<div class="mincho">${SIDE_NAME[g.active]} のターン</div>`, 1300, turnTimer);
  }
  if (bn) {
    bannerTimer = flash("banner", `<b class="mincho">${esc(bn.name)}</b><span>${esc(bn.text)}</span>`, 1800, bannerTimer);
    if (bn.text.includes("ランダム")) randomTimer = flash("random", null, 1000, randomTimer);
  }
  if (phaseBefore === 1) mullMask = 0;
  if (g.winner !== -1) log.unshift(g.winner === 2 ? "引き分け" : `${SIDE_NAME[g.winner]} の勝ち`);
  sel = null; selChoice = null;
  render();
}

function undo() {
  const prev = history.pop();
  if (!prev) return;
  g = prev;
  log.unshift("(1手戻した)");
  sel = null; selChoice = null; pops = [];
  $("menu").hidden = true;
  render();
}

// ---------- 選んでいる手の候補 ----------
function selActs(acts: Action[]): Action[] {
  if (sel === null) return [];
  return acts.filter((a) => (sel! >= 0 ? aKind(a) === AK.PlayCard && aIndex(a) === sel : aKind(a) === AK.Burst && aIndex(a) === -1 - sel!)
    && (selChoice === null || aChoice(a) === selChoice));
}
function choiceLabelsOfSel(): string[] | undefined {
  if (sel === null) return;
  if (sel >= 0) return CARDS[g.players[g.active].hand[sel].defId].choiceLabels;
  return undefined;
}

// ---------- 描画 ----------
const ABBR: Record<number, string> = {
  [S.Taunt]: "挑", [S.Charge]: "蓄", [S.Vulnerable]: "軟", [S.Sturdy]: "堅", [S.Empower]: "強", [S.Weaken]: "倦", [S.WeakPoint]: "弱",
  [S.SpecialEff]: "特", [S.TempSpecialEff]: "特+", [S.SpecialEffDown]: "特-", [S.Strength]: "力", [S.Barrier]: "盾", [S.Counter]: "反",
  [S.Paralyze]: "麻", [S.FullParalyze]: "完", [S.Entangle]: "纏", [S.Poison]: "毒", [S.Bleed]: "血", [S.Coma]: "昏", [S.ComaResist]: "耐",
  [S.Slow]: "鈍", [S.Grief]: "傷", [S.Void]: "虚", [S.Countdown]: "数", [S.BlissfulSleep]: "眠", [S.SinMark]: "罪", [S.OnceInLifetime]: "期",
  [S.Growth]: "成", [S.FeatherSeed]: "羽", [S.Confusion]: "錯", [S.CardInhibit]: "阻", [S.MadnessSeal]: "封", [S.DeathMatch]: "闘", [S.ApBorrow]: "借",
  [S.RotanBuff]: "ロ", [S.LilyPainMadness]: "痛", [S.FaintGravity]: "重", [S.TaisBloodGuide]: "導",
};
function statusHtml(u: number): string {
  let r = "";
  for (let s = 0; s < S.NUM; s++) {
    const v = gs(g, u, s);
    const ab = ABBR[s];
    if (!v || !ab) continue;
    const k = STATUS[s].kind;
    const cls = k === Kind.Buff ? "b" : k === Kind.Debuff ? "d" : "o";
    r += `<span class="st ${cls}" title="${esc(STATUS_LABEL[s] || "")}">${ab}${v > 1 || s === S.Poison || s === S.Bleed || s === S.Counter ? `<sub>${v}</sub>` : ""}</span>`;
  }
  return r;
}

const X_SELF = [970, 780, 590, 400]; // slot0(前列)が中央寄り
const X_OPP = [1370, 1560, 1750, 1940];

function unitHtml(u: number, left: boolean, targets: Set<number>, burstable: Set<number>): string {
  const ch = charOf(u);
  const x = (left ? X_SELF : X_OPP)[u & 3] - 100;
  const hp = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp), sh = gu(g, u, U.Shield), md = gu(g, u, U.Madness);
  const f = gu(g, u, U.FateDefId);
  const isT = targets.has(u);
  const pop = pops.filter((p) => p.u === u).map((p) => `<div class="pop ${p.cls}">${esc(p.text)}</div>`).join("");
  return `<div class="unit${left ? "" : " en"}${alive(g, u) ? "" : " dead"}${isT ? " tgt" : ""}" style="left:${x}px" data-u="${u}">
    ${burstable.has(u) ? `<button class="burstBtn${sel === -1 - u ? " sel" : ""}" data-b="${u}">狂気解放</button>` : ""}
    ${charSquare(esc(ch.name), ch.attr, !left)}
    <div class="plate">${attrIcon(ch.attr)}
      <div class="bars">
        <div class="hpb"><i style="width:${(100 * hp) / mx}%"></i><b>${alive(g, u) ? hp : "死亡"}</b></div>
        <div class="mdb${md >= 100 ? " full" : ""}"><i style="width:${md}%"></i><b>${md}</b></div>
      </div>
      <div class="fslot">${f ? fateArt(CARDS[f].name) : ""}</div>
      ${sh ? `<div class="shield">シールド ${sh}</div>` : ""}
    </div>
    <div class="sts">${statusHtml(u)}</div>
    ${pop}
  </div>`;
}

function cardHtml(i: number, n: number, playable: boolean): string {
  const side = g.active;
  const c = g.players[side].hand[i];
  const d = CARDS[c.defId];
  const cost = d.cost === "null" ? "" : d.cost === "x" ? "X" : String(effCost(g, side, c));
  const span = 1400 - 226;
  const step = n > 1 ? Math.min(232, span / (n - 1)) : 0;
  const total = step * (n - 1) + 226;
  const left = (1400 - total) / 2 + step * i;
  const rot = n > 1 ? (i - (n - 1) / 2) * 2.2 : 0;
  let pic: string;
  if (d.kind === "fate") pic = fateArt(d.name);
  else if (c.owner >= 0) { const ch = charOf(c.owner); pic = `<div class="ph" style="--ac:${ATTR[ch.attr]}">${esc(ch.name)}</div>`; }
  else pic = `<div class="ph">キーオーダー</div>`;
  const tags = [d.uses ? `残り${c.usesLeft}` : "", d.prepare ? `準備${d.prepare}` : "", d.phantom ? "幻影" : "", c.bonusDmg ? `+${c.bonusDmg}` : "", c.powerPctMod ? `+${c.powerPctMod}%` : "", c.buriedPain ? `痛み${c.buriedPain}` : ""].filter(Boolean).join(" ");
  return `<button class="card k-${d.kind}${playable ? "" : " no"}${sel === i ? " sel" : ""}" data-i="${i}" style="left:${left}px;transform:rotate(${rot}deg)">
    <div class="top"><span class="cost mincho">${cost}</span><span class="nm mincho">${esc(d.name)}</span></div>
    <div class="pic">${pic}${tags ? `<span class="tag">${esc(tags)}</span>` : ""}</div>
    <div class="tx">${esc(textOf(c.defId))}</div>
  </button>`;
}

function faceHtml(defId: number, owner: number, cost: string, cls = "", tags = ""): string {
  const d = CARDS[defId];
  let pic: string;
  if (d.kind === "fate") pic = fateArt(d.name);
  else if (owner >= 0) { const ch = charOf(owner); pic = `<div class="ph" style="--ac:${ATTR[ch.attr]}">${esc(ch.name)}</div>`; }
  else pic = `<div class="ph">キーオーダー</div>`;
  return `<div class="card k-${d.kind} ${cls}">
    <div class="top"><span class="cost mincho">${cost}</span><span class="nm mincho">${esc(d.name)}</span></div>
    <div class="pic">${pic}${tags ? `<span class="tag">${esc(tags)}</span>` : ""}</div>
    <div class="tx">${esc(textOf(defId))}</div></div>`;
}
const costText = (side: number, i: number) => {
  const c = g.players[side].hand[i];
  const d = CARDS[c.defId];
  return d.cost === "null" ? "" : d.cost === "x" ? "X" : String(effCost(g, side as Side, c));
};

function renderMulligan() {
  const m = $("mull");
  if (g.phase !== 1 || isCpu(g.active)) { m.hidden = true; return; }
  const p = g.players[g.active];
  const cards = p.hand.slice(0, 5).map((c, i) => {
    const out = (mullMask >> i) & 1;
    const d = CARDS[c.defId];
    const cost = d.cost === "null" ? "" : d.cost === "x" ? "X" : String(d.cost);
    return `<button class="mc${out ? " out" : ""}" data-m="${i}">${faceHtml(c.defId, c.owner, cost)}
      <svg class="x" viewBox="0 0 100 100"><path d="M10 10L90 90M90 10L10 90" stroke="#e0303a" stroke-width="12" stroke-linecap="round"/></svg>
      <span class="lab">${out ? "置き換え" : ""}</span></button>`;
  }).join("");
  m.innerHTML = `<h3 class="mincho">${SIDE_NAME[g.active]}:置き換えるカードを選ぶ</h3><div class="row">${cards}</div>
    <button class="btnx" id="mullOk">確定</button>`;
  m.hidden = false;
}

function render() {
  fit();
  renderMulligan();
  const me = g.active, op = (me ^ 1) as Side;
  const acts = legalActions(g);
  const cand = selActs(acts);
  const targets = new Set<number>();
  for (const a of cand) if (aTarget(a) >= 0) targets.add(aTarget(a));
  const burstable = new Set<number>();
  for (const a of acts) if (aKind(a) === AK.Burst) burstable.add(aIndex(a));
  const playable = new Set<number>();
  if (!g.pending) for (const a of acts) if (aKind(a) === AK.PlayCard) playable.add(aIndex(a));

  // 上
  $("team").innerHTML = [0, 1, 2, 3].map((s) => { const ch = charOf(me * 4 + s); return `<div class="port" style="background:${ATTR[ch.attr]}">${esc(ch.name)}</div>`; }).join("") + `<div class="port k">プレイヤーA</div>`;
  const po = g.players[op];
  $("oppAp").innerHTML = `<b>${po.ap}</b><small>/${po.apMax}</small>`;
  $("oppName").textContent = `相手 ${SIDE_NAME[op]}`;
  $("oppCounts").innerHTML = `<span>手札 ${po.hand.length}/${handLimit(g, op)}</span><span>山札 ${po.deck.length}</span>`;
  $("oppAv").textContent = SIDE_NAME[op];
  // 覚醒体
  let us = "";
  for (let s = 0; s < 4; s++) us += unitHtml(me * 4 + s, true, targets, burstable);
  for (let s = 0; s < 4; s++) us += unitHtml(op * 4 + s, false, targets, burstable);
  $("units").innerHTML = us;
  // 下
  const pm = g.players[me];
  $("meAv").textContent = SIDE_NAME[me];
  $("meName").textContent = `${SIDE_NAME[me]}・プレイヤーA`;
  $("meAp").innerHTML = `<b>${pm.ap}</b><small>/${pm.apMax}</small>`;
  $("meCounts").innerHTML = `<span>手札 <b>${pm.hand.length}</b>/${handLimit(g, me)}</span><span>山札 ${pm.deck.length}</span>`;
  $("turnInfo").textContent = `ターン${g.turn}・ラウンド${g.round}`;
  $("hand").innerHTML = g.phase === 1 ? "" : pm.hand.map((_, i) => cardHtml(i, pm.hand.length, playable.has(i))).join("");
  $("preview").innerHTML = sel !== null && sel >= 0 && pm.hand[sel] ? faceHtml(pm.hand[sel].defId, pm.hand[sel].owner, costText(me, sel)) : "";
  ($("end") as HTMLButtonElement).disabled = g.winner !== -1 || !!g.pending;
  // メッセージ
  let msg = "";
  if (g.winner !== -1) msg = g.winner === 2 ? "引き分け" : `${SIDE_NAME[g.winner]} の勝ち`;
  else if (g.phase === 1) msg = "マリガン";
  else if (sel !== null && targets.size) msg = "対象へドラッグするか、対象を押してください";
  else if (sel !== null && sel >= 0) msg = "上へドラッグするか、もう一度押すと使います";
  else msg = `${SIDE_NAME[me]} の番`;
  $("msg").textContent = msg;
  $("cancel").hidden = sel === null;
  // 選択の重ね表示
  const pick = $("pick");
  let ov = "";
  if (g.pending) {
    ov = `<h3 class="mincho">1枚選ぶ</h3><div class="opts">` + acts.map((a) => {
      const id = g.pending!.options[aIndex(a)];
      const d = CARDS[id];
      return `<button class="optc" data-a="${a}">${d.kind === "fate" ? fateArt(d.name) : ""}<b class="mincho">${esc(d.name)}</b><p>${esc(textOf(id))}</p></button>`;
    }).join("") + `</div>`;
  } else if (sel !== null && selChoice === null) {
    const labels = choiceLabelsOfSel();
    const chs = [...new Set(cand.map(aChoice))];
    if (labels && chs.length > 1) {
      ov = `<h3 class="mincho">どちらを使う?</h3><div class="opts">` + chs.map((c) => `<button class="optc" data-c="${c}"><b>${esc(labels[c])}</b></button>`).join("") + `</div><button class="btnx" id="cancel2">やめる</button>`;
    }
  }
  pick.innerHTML = ov;
  pick.hidden = !ov;
  $("log").innerHTML = log.slice(0, 150).map((l) => `<li>${esc(l)}</li>`).join("");
  if (isCpu(me) && g.winner === -1) { $("msg").textContent = `${SIDE_NAME[me]}(CPU)が考えています`; ($("end") as HTMLButtonElement).disabled = true; }
  cpuTick();
}

function selectThen() {
  const cand = selActs(legalActions(g));
  if (cand.length === 0) { sel = null; selChoice = null; return render(); }
  const labels = choiceLabelsOfSel();
  const chs = new Set(cand.map(aChoice));
  if (labels && chs.size > 1 && selChoice === null) return render(); // 選択肢を出す
  render();
}

document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest("button, .unit") as HTMLElement | null;
  if (!el) return;
  if ((el as HTMLButtonElement).disabled) return;
  const id = el.id;
  if (g && isCpu(g.active) && g.winner === -1 && !["gear", "close", "new", "undo", "logBtn"].includes(id)) return;
  if (id === "gear") { $("menu").hidden = false; clearTimeout(cpuTimer); return; }
  if (id === "close") { $("menu").hidden = true; return render(); }
  if (id === "new") return start();
  if (id === "undo") return undo();
  if (id === "end") return act(legalActions(g).find((a) => aKind(a) === AK.EndTurn)!);
  if (id === "cancel" || id === "cancel2") { sel = null; selChoice = null; return render(); }
  if (id === "logBtn") { $("log").hidden = !$("log").hidden; return; }
  if (el.dataset.m !== undefined) { mullMask ^= 1 << Number(el.dataset.m); return renderMulligan(); }
  if (id === "mullOk") return act(pack(AK.Mulligan, mullMask));
  if (el.dataset.a) return act(Number(el.dataset.a));
  if (el.dataset.c) { selChoice = Number(el.dataset.c); return selectThen(); }
  if (el.dataset.i !== undefined) {
    const i = Number(el.dataset.i);
    if (dragMoved) return;
    if (sel === i) {
      const cand = selActs(legalActions(g));
      if (cand.length && cand.every((a) => aTarget(a) < 0) && (selChoice !== null || new Set(cand.map(aChoice)).size === 1)) return act(cand[0]);
      sel = null; selChoice = null; return render();
    }
    if (el.classList.contains("no")) { sel = null; selChoice = null; $("msg").textContent = "このカードは今は使えません"; return; }
    sel = i; selChoice = null; pops = [];
    return selectThen();
  }
  if (el.dataset.b !== undefined) {
    const u = Number(el.dataset.b);
    if (sel === -1 - u) { sel = null; return render(); }
    sel = -1 - u; selChoice = null; pops = [];
    const cand = selActs(legalActions(g));
    if (cand.length && cand.every((a) => aTarget(a) < 0)) return act(cand[0]);
    return selectThen();
  }
  if (el.dataset.u !== undefined && el.classList.contains("tgt")) {
    const u = Number(el.dataset.u);
    const a = selActs(legalActions(g)).find((x) => aTarget(x) === u);
    if (a !== undefined) act(a);
  }
});

// ---------- ドラッグで出す(実機の操作感) ----------
let drag: { i: number; x0: number; y0: number } | null = null;
let dragMoved = false;
function ghostAt(x: number, y: number) {
  const gh = $("ghost");
  const sc = view.s * 1.05;
  gh.style.transform = view.rot
    ? `translate(${x + 165 * sc}px,${y - 113 * sc}px) rotate(90deg) scale(${sc})`
    : `translate(${x - 113 * sc}px,${y - 165 * sc}px) scale(${sc})`;
}
function unitAt(x: number, y: number): HTMLElement | null {
  const gh = $("ghost");
  const was = gh.hidden;
  gh.hidden = true;
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  gh.hidden = was;
  return el?.closest(".unit") as HTMLElement | null;
}
document.addEventListener("pointerdown", (e) => {
  const el = (e.target as HTMLElement).closest(".card[data-i]") as HTMLElement | null;
  dragMoved = false;
  if (!el || el.classList.contains("no") || !g || isCpu(g.active)) return;
  drag = { i: Number(el.dataset.i), x0: e.clientX, y0: e.clientY };
});
document.addEventListener("pointermove", (e) => {
  if (!drag) return;
  if (!dragMoved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 14) return;
  if (!dragMoved) {
    dragMoved = true;
    sel = drag.i; selChoice = null; pops = [];
    render();
    const side = g.active, c = g.players[side].hand[drag.i];
    $("ghost").innerHTML = faceHtml(c.defId, c.owner, costText(side, drag.i));
    $("ghost").hidden = false;
  }
  ghostAt(e.clientX, e.clientY);
  for (const u of document.querySelectorAll(".unit.hover")) u.classList.remove("hover");
  const u = unitAt(e.clientX, e.clientY);
  if (u?.classList.contains("tgt")) u.classList.add("hover");
});
document.addEventListener("pointerup", (e) => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!dragMoved) return;
  $("ghost").hidden = true;
  const cand = selActs(legalActions(g));
  const u = unitAt(e.clientX, e.clientY);
  const overHand = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest("#hand");
  const chs = new Set(cand.map(aChoice));
  if (u && u.classList.contains("tgt")) {
    const t = Number(u.dataset.u);
    const as = cand.filter((a) => aTarget(a) === t);
    if (as.length === 1) return act(as[0]);
    return render(); // 選択肢があるカードは選んでから
  }
  if (!overHand && cand.length && cand.every((a) => aTarget(a) < 0)) {
    if (chs.size === 1) return act(cand[0]);
    return render(); // 選択肢を出す
  }
  void d;
  render();
});

function teamLabel(t: Team) { return t.chars.join("・"); }
function setup() {
  const opts = PROTO_TEAMS.map((t, i) => `<option value="${i}">編成${i + 1}:${esc(teamLabel(t))}</option>`).join("");
  $("teamA").innerHTML = opts;
  $("teamB").innerHTML = opts;
  ($("teamB") as HTMLSelectElement).value = "1";
  $("log").hidden = true;
  start();
}
setup();
void BURST_TEXT;
