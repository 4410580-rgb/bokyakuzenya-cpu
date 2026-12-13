// 確認用の対戦ページ(シンプル版)。操作は実機に合わせる:
//  手札をタップ → 持ち上がり、使うキャラが光り、対象に黄色い輪 → 対象をタップで使う(対象なしはもう一度タップ)
//  手札を押したままドラッグ → 対象の上で離すと使う(対象なしは手札より上で離すと使う。手札の上で離すとやめる)
//  片方だけ自分で操作する時は自分が下、両方自分の時は番の側が下
import {
  newGame, legalActions, step, cloneGame, gu, gs, alive, effCost, handLimit, U, CARDS, CHAR_LIST,
  aKind, aIndex, aTarget, aChoice, AK, pack, type GameState, type Action, type Team, type Side,
} from "../engine/index.ts";
import { STATUS, Kind } from "../engine/rules/statusTable.ts";
import { PROTO_TEAMS, randomTeam } from "../verify/teams.ts";
import { CARD_TEXT, BURST_TEXT, STATUS_LABEL } from "./texts.ts";
import { fateArt, ATTR } from "./art.ts";
import { beamMove } from "../ai/beam.ts";

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const SIDE = ["A", "B"];

let g: GameState;
let history: GameState[] = [];
let log: string[] = [];
let sel: number | null = null; // 手札の index、または -1-u(狂気解放)
let selChoice: number | null = null;
let pops: { u: number; text: string; cls: string }[] = [];
let info = ""; // 情報の帯に出す HTML(空なら既定のメッセージ)
let flashUntil = 0;
let played: { name: string; text: string; c: string }[] = []; // このターンに使ったカード
let cpuTimer = 0, turnTimer = 0, infoTimer = 0;
let mullMask = 0;

const isCpu = (s: number) => (($(s === 0 ? "ctlA" : "ctlB") as HTMLSelectElement).value === "c");
/** 下に出す側 */
function bottom(): Side {
  const h = [0, 1].filter((s) => !isCpu(s));
  return (h.length === 1 ? h[0] : h.length === 0 ? 0 : g.active) as Side;
}
const canAct = () => g.winner === -1 && !isCpu(g.active) && g.active === bottom();
const charOf = (u: number) => CHAR_LIST[g.charIds[u]];
const unitName = (u: number) => `${SIDE[u >> 2]}・${charOf(u).name}`;
const textOf = (defId: number) => CARD_TEXT[CARDS[defId].key] ?? CARDS[defId].text ?? "";
const burstText = (u: number) => { const ch = charOf(u); return BURST_TEXT[ch.key] ?? ch.burst?.text ?? ""; };
const colorOfCard = (defId: number, owner: number) =>
  CARDS[defId].kind === "fate" ? "#7a5ab0" : owner >= 0 ? ATTR[charOf(owner).attr] : "#8a7238";

function cpuTick() {
  clearTimeout(cpuTimer);
  if (!g || g.winner !== -1 || !isCpu(g.active) || !$("menu").hidden) return;
  cpuTimer = setTimeout(() => { if (g.winner === -1 && isCpu(g.active)) act(beamMove(g, { width: 16 })); }, 750) as unknown as number;
}

// ---------- 対戦 ----------
function teamOf(v: string): Team { return v === "r" ? randomTeam((Date.now() ^ (Math.random() * 1e9)) >>> 0) : PROTO_TEAMS[Number(v)]; }
function start() {
  const first = ($("first") as HTMLSelectElement).value;
  const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  g = newGame([teamOf(($("teamA") as HTMLSelectElement).value), teamOf(($("teamB") as HTMLSelectElement).value)], seed, first === "r" ? undefined : (Number(first) as Side));
  history = [];
  log = [`対戦開始。先攻は ${SIDE[g.firstSide]}(後攻に「後の先」)`];
  sel = null; selChoice = null; pops = []; played = []; info = "";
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

function setInfo(html: string, ms = 0) {
  info = html;
  clearTimeout(infoTimer);
  if (ms) { flashUntil = Date.now() + ms; infoTimer = setTimeout(() => { info = ""; renderInfo(); }, ms) as unknown as number; }
}

function act(a: Action) {
  const k = aKind(a);
  const line = describe(a);
  // 使ったカードを帯と履歴に出す
  if (k === AK.PlayCard || k === AK.Burst) {
    const who = SIDE[g.active];
    let name: string, text: string, c: string;
    if (k === AK.Burst) { const u = aIndex(a); name = `${charOf(u).name} の狂気解放`; text = burstText(u); c = "#f2d24b"; }
    else { const cd = g.players[g.active].hand[aIndex(a)]; const d = CARDS[cd.defId]; name = (cd.owner >= 0 ? charOf(cd.owner).name + "「" : "「") + d.name + "」"; text = textOf(cd.defId); c = colorOfCard(cd.defId, cd.owner); }
    played.push({ name, text, c });
    setInfo(`<b>${esc(who)}:${esc(name)}</b><span>${esc(text)}</span>`, 1800);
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
    if (dm > 0 && alive(g, u) && !dh && !ds) pops.push({ u, text: `狂気+${dm}`, cls: "md" });
    if (died) { parts.push("撃破"); pops.push({ u, text: "撃破", cls: "ko" }); }
    if (rev) parts.push("復活");
    if (parts.length) ch.push(`${unitName(u)} ${parts.join(" ")}`);
  }
  log.unshift(line + (ch.length ? `:${ch.join("、")}` : ""));
  if (g.turn !== turnBefore) {
    played = [];
    log.unshift(`── ターン${g.turn}(${SIDE[g.active]} の番)`);
    $("turnBn").innerHTML = `<div>${SIDE[g.active]} のターン${isCpu(g.active) ? "(CPU)" : ""}</div>`;
    $("turnBn").classList.add("on");
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => $("turnBn").classList.remove("on"), 1100) as unknown as number;
  }
  if (phaseBefore === 1) mullMask = 0;
  if (g.winner !== -1) log.unshift(g.winner === 2 ? "引き分け" : `${SIDE[g.winner]} の勝ち`);
  sel = null; selChoice = null;
  render();
}

function undo() {
  const prev = history.pop();
  if (!prev) return;
  g = prev;
  log.unshift("(1手戻した)");
  sel = null; selChoice = null; pops = []; info = "";
  $("menu").hidden = true;
  render();
}

// ---------- 選んでいる手 ----------
function selActs(acts = legalActions(g)): Action[] {
  if (sel === null) return [];
  return acts.filter((a) => (sel! >= 0 ? aKind(a) === AK.PlayCard && aIndex(a) === sel : aKind(a) === AK.Burst && aIndex(a) === -1 - sel!)
    && (selChoice === null || aChoice(a) === selChoice));
}
/** 対象なしで、選択肢も決まっている → そのまま使える手 */
function readyNoTarget(cand: Action[]): Action | null {
  if (!cand.length || cand.some((a) => aTarget(a) >= 0)) return null;
  return new Set(cand.map(aChoice)).size === 1 ? cand[0] : null;
}
function clearSel() { sel = null; selChoice = null; }
function selectCard(i: number) {
  sel = i; selChoice = null; pops = []; info = "";
  const cand = selActs();
  if (!cand.length) { clearSel(); setInfo(`<span class="m">このカードは今は使えません</span>`, 1500); }
}

// ---------- 描画 ----------
const ABBR: Record<number, string> = {};
STATUS_LABEL.forEach((l, s) => { if (l && !/^ロータン/.test(l)) ABBR[s] = l; });
function statusList(u: number, full: boolean): string[] {
  const r: string[] = [];
  for (let s = 0; s < STATUS_LABEL.length; s++) {
    const v = gs(g, u, s);
    if (!v || !STATUS_LABEL[s]) continue;
    const k = STATUS[s]?.kind;
    const cls = k === Kind.Buff ? "b" : k === Kind.Debuff ? "d" : "o";
    const lab = STATUS_LABEL[s];
    const shortLab = full ? lab : lab.length > 2 ? lab.slice(0, 2) : lab;
    r.push(`<span class="st ${cls}">${esc(shortLab)}${v > 1 ? v : ""}</span>`);
  }
  return r;
}

function unitHtml(u: number, enemy: boolean, front: number, targets: Set<number>, burstable: Set<number>, actor: number): string {
  const ch = charOf(u);
  const hp = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp), sh = gu(g, u, U.Shield), md = gu(g, u, U.Madness);
  const f = gu(g, u, U.FateDefId);
  const cls = ["unit", enemy ? "en" : "", alive(g, u) ? "" : "dead", targets.has(u) ? "tgt" : "", u === actor ? "actor" : "", md >= 100 ? "full" : ""].filter(Boolean).join(" ");
  const pop = pops.filter((p) => p.u === u).map((p) => `<div class="pop ${p.cls}">${esc(p.text)}</div>`).join("");
  return `<div class="${cls}" data-u="${u}">
    ${burstable.has(u) ? `<button class="burst${sel === -1 - u ? " sel" : ""}" data-b="${u}">狂気解放</button>` : ""}
    <div class="face" style="--ac:${ATTR[ch.attr] ?? "#777"}">${(u & 3) === front ? `<span class="fr">前</span>` : ""}${esc(ch.name)}${f ? `<span class="ft">${fateArt(CARDS[f].name)}</span>` : ""}</div>
    <div class="hp"><i style="width:${(100 * hp) / mx}%"></i><b>${alive(g, u) ? hp : "死亡"}</b>${sh ? `<span class="sh">+${sh}</span>` : ""}</div>
    <div class="md"><i style="width:${Math.min(100, md)}%"></i></div>
    <div class="sts">${statusList(u, false).join("")}</div>
    ${pop}
  </div>`;
}

function cardFace(defId: number, owner: number, cost: string, extra = "", attrs = "", style = "", tag = ""): string {
  const d = CARDS[defId];
  const ownLab = d.kind === "fate" ? "運命の札" : owner >= 0 ? charOf(owner).name : "キーオーダー";
  return `<button class="card${extra}" ${attrs} style="--ac:${colorOfCard(defId, owner)};${style}">
    <span class="cost">${cost}</span>${d.kind === "fate" ? `<span class="art">${fateArt(d.name)}</span>` : ""}
    <span class="nm">${esc(d.name)}</span><span class="own">${esc(ownLab)}</span>${tag ? `<span class="tag">${esc(tag)}</span>` : ""}</button>`;
}
function costText(side: number, i: number): string {
  const c = g.players[side].hand[i];
  const d = CARDS[c.defId];
  return d.cost === "null" ? "" : d.cost === "x" ? "X" : String(effCost(g, side as Side, c));
}
function tagsOf(side: number, i: number): string {
  const c = g.players[side].hand[i];
  const d = CARDS[c.defId];
  return [d.uses ? `残り${c.usesLeft}回` : "", d.prepare ? `準備${d.prepare}` : "", d.phantom ? "幻影" : "", c.bonusDmg ? `威力+${c.bonusDmg}` : "", c.powerPctMod ? `威力+${c.powerPctMod}%` : "", c.buriedPain ? `埋もれた痛み${c.buriedPain}` : ""].filter(Boolean).join("・");
}

function renderHand(me: Side, playable: Set<number>) {
  const hand = $("hand");
  const p = g.players[me];
  if (g.phase === 1) { hand.innerHTML = ""; return; }
  const W = hand.clientWidth;
  const cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ch")) || 76;
  const n = p.hand.length;
  const stepX = n > 1 ? Math.min(cw + 6, (W - cw) / (n - 1)) : 0;
  const left0 = (W - (stepX * (n - 1) + cw)) / 2;
  const mine = canAct() && me === g.active;
  hand.innerHTML = p.hand.map((c, i) => {
    const t = tagsOf(me, i);
    const cls = (mine ? (playable.has(i) ? " ok" : " no") : "") + (sel === i ? " sel" : "");
    return cardFace(c.defId, c.owner, costText(me, i), cls, `data-i="${i}"`, `left:${left0 + stepX * i}px`, t);
  }).join("");
}

function defaultInfo(): string {
  const me = g.active;
  if (g.winner !== -1) return `<b class="m">${g.winner === 2 ? "引き分け" : `${SIDE[g.winner]} の勝ち`}</b><span>☰ から新しい対戦</span>`;
  if (isCpu(me)) return `<span class="m">${SIDE[me]}(CPU)が考えています…</span>`;
  if (g.pending) return `<span class="m">カードを1枚選んでください</span>`;
  if (sel !== null) {
    const cand = selActs();
    const targets = new Set(cand.filter((a) => aTarget(a) >= 0).map(aTarget));
    let head: string, body: string, tags = "";
    if (sel >= 0) {
      const c = g.players[me].hand[sel];
      const d = CARDS[c.defId];
      head = `${costText(me, sel)} ${d.name}`; body = textOf(c.defId); tags = tagsOf(me, sel);
    } else { head = `${charOf(-1 - sel).name} の狂気解放`; body = burstText(-1 - sel); }
    let tail = "";
    const labels = sel >= 0 ? CARDS[g.players[me].hand[sel].defId].choiceLabels : undefined;
    const chs = [...new Set(selActs().map(aChoice))];
    if (labels && chs.length > 1 && selChoice === null) tail = chs.map((c) => `<button class="ch" data-c="${c}">${esc(labels[c])}</button>`).join("");
    else tail = `<span class="m">${targets.size ? "黄色い輪の対象をタップ" : "もう一度タップで使う"}</span>`;
    return `<b>${esc(head)}</b><span>${esc(body)}</span>${tags ? `<span class="m">${esc(tags)}</span>` : ""}${tail}`;
  }
  return `<span>${SIDE[me]} の番。手札をタップして選ぶ</span>`;
}
function renderInfo() {
  const el = $("info");
  el.innerHTML = info || defaultInfo();
  if (info && Date.now() < flashUntil) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
}

function renderMulligan() {
  const m = $("mull");
  if (g.phase !== 1 || isCpu(g.active)) { m.hidden = true; return; }
  const p = g.players[g.active];
  m.innerHTML = `<h3>${SIDE[g.active]}:置き換えるカードをタップ</h3><div class="row">${p.hand.slice(0, 5).map((c, i) => {
    const d = CARDS[c.defId];
    return cardFace(c.defId, c.owner, d.cost === "null" ? "" : d.cost === "x" ? "X" : String(d.cost), (mullMask >> i) & 1 ? " out" : "", `data-m="${i}"`);
  }).join("")}</div><div id="mullTx">カードを押すと効果が出ます</div><button class="btn" id="mullOk">確定</button>`;
  m.hidden = false;
}

function render() {
  renderMulligan();
  const me = bottom(), op = (me ^ 1) as Side;
  const acts = legalActions(g);
  const human = canAct();
  const cand = human ? selActs(acts) : [];
  const targets = new Set<number>();
  for (const a of cand) if (aTarget(a) >= 0) targets.add(aTarget(a));
  const burstable = new Set<number>();
  if (human && !g.pending) for (const a of acts) if (aKind(a) === AK.Burst) burstable.add(aIndex(a));
  const playable = new Set<number>();
  if (human && !g.pending) for (const a of acts) if (aKind(a) === AK.PlayCard) playable.add(aIndex(a));
  let actor = -1;
  if (sel !== null) actor = sel >= 0 ? g.players[g.active].hand[sel]?.owner ?? -1 : -1 - sel;

  $("turn").textContent = `T${g.turn}`;
  $("hist").innerHTML = played.map((p, i) => `<button data-h="${i}" style="--c:${p.c}">${esc(p.name)}</button>`).join("");
  const po = g.players[op];
  $("opp").innerHTML = `相手 ${SIDE[op]}${isCpu(op) ? "(CPU)" : ""} <b>${po.ap}</b>/${po.apMax}<br>手札 ${po.hand.length}・山札 ${po.deck.length}`;
  const frontOf = (s: number) => { for (let i = 0; i < 4; i++) if (alive(g, s * 4 + i)) return i; return -1; };
  const row = (s: Side, enemy: boolean) => [0, 1, 2, 3].map((i) => unitHtml(s * 4 + i, enemy, frontOf(s), targets, burstable, actor)).join("");
  $("rowMe").innerHTML = row(me, false);
  $("rowOpp").innerHTML = row(op, true);
  const pm = g.players[me];
  $("ap").innerHTML = `${pm.ap}<small>/${pm.apMax}</small>`;
  $("cnt").textContent = `${SIDE[me]}${isCpu(me) ? "(CPU)" : ""}・手札 ${pm.hand.length}/${handLimit(g, me)}・山札 ${pm.deck.length}`;
  renderHand(me, playable);
  const end = $("end") as HTMLButtonElement;
  end.disabled = !human || !!g.pending || g.phase === 1;
  end.classList.toggle("go", human && !g.pending && playable.size === 0);
  renderInfo();
  // カードを1枚選ぶ(山札の上から等)
  const pick = $("pick");
  if (g.pending && human) {
    pick.innerHTML = `<h3>1枚選ぶ</h3><div class="opts">${acts.map((a) => {
      const id = g.pending!.options[aIndex(a)];
      const d = CARDS[id];
      return `<button class="optc" data-a="${a}">${d.kind === "fate" ? fateArt(d.name) : ""}<b>${esc(d.name)}</b><p>${esc(textOf(id))}</p></button>`;
    }).join("")}</div>`;
    pick.hidden = false;
  } else pick.hidden = true;
  $("log").innerHTML = log.slice(0, 200).map((l) => `<li>${esc(l)}</li>`).join("");
  cpuTick();
}

function unitInfo(u: number): string {
  const ch = charOf(u);
  const f = gu(g, u, U.FateDefId);
  const sts = statusList(u, true);
  return `<b>${esc(unitName(u))}</b><span>${esc(ch.attr)}・ライフ ${gu(g, u, U.Hp)}/${gu(g, u, U.MaxHp)}・シールド ${gu(g, u, U.Shield)}・狂気 ${gu(g, u, U.Madness)}</span>`
    + (sts.length ? `<span class="sts">${sts.join("")}</span>` : "")
    + (f ? `<span>運命の札「${esc(CARDS[f].name)}」${esc(textOf(f))}</span>` : "")
    + `<span class="m">狂気解放:${esc(burstText(u))}</span>`;
}

// ---------- タップ ----------
document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest("button, .unit, #field") as HTMLElement | null;
  if (!el || (el as HTMLButtonElement).disabled) return;
  const id = el.id;
  if (id === "gear") { $("menu").hidden = false; clearTimeout(cpuTimer); return; }
  if (id === "close") { $("menu").hidden = true; return render(); }
  if (id === "new") return start();
  if (id === "undo") return undo();
  if (id === "logBtn") { $("log").hidden = !$("log").hidden; return; }
  if (el.dataset.h !== undefined) { const p = played[Number(el.dataset.h)]; setInfo(`<b>${esc(p.name)}</b><span>${esc(p.text)}</span>`, 4000); return renderInfo(); }
  if (el.dataset.m !== undefined) {
    const i = Number(el.dataset.m);
    mullMask ^= 1 << i;
    renderMulligan();
    const c = g.players[g.active].hand[i];
    $("mullTx").textContent = `${CARDS[c.defId].name}:${textOf(c.defId)}`;
    return;
  }
  if (id === "mullOk") return act(pack(AK.Mulligan, mullMask));
  if (el.dataset.i !== undefined && e.detail === 0) return tapCard(Number(el.dataset.i)); // キーボード
  if (el.dataset.i !== undefined) return; // 指・マウスは pointer で処理
  if (!canAct()) { if (el.dataset.u !== undefined) { setInfo(unitInfo(Number(el.dataset.u)), 6000); renderInfo(); } return; }
  if (id === "end") return act(legalActions(g).find((a) => aKind(a) === AK.EndTurn)!);
  if (el.dataset.a) return act(Number(el.dataset.a));
  if (el.dataset.c) {
    selChoice = Number(el.dataset.c);
    const a = readyNoTarget(selActs());
    return a !== null ? act(a) : render();
  }
  if (el.dataset.b !== undefined) {
    const u = Number(el.dataset.b);
    if (sel === -1 - u) { const a = readyNoTarget(selActs()); if (a !== null) return act(a); clearSel(); return render(); }
    sel = -1 - u; selChoice = null; pops = []; info = "";
    return render();
  }
  if (el.dataset.u !== undefined) {
    const u = Number(el.dataset.u);
    if (sel !== null && el.classList.contains("tgt")) {
      const as = selActs().filter((x) => aTarget(x) === u);
      if (as.length === 1) return act(as[0]);
    }
    if (sel !== null) { clearSel(); render(); }
    setInfo(unitInfo(u), 6000);
    return renderInfo();
  }
  if (id === "field" && sel !== null) { clearSel(); render(); }
});

function tapCard(i: number) {
  if (!canAct() || g.pending) return;
  if (sel === i) {
    const a = readyNoTarget(selActs());
    if (a !== null) return act(a);
    clearSel(); return render();
  }
  selectCard(i);
  render();
}

// ---------- ドラッグで出す ----------
let drag: { i: number; x0: number; y0: number; moved: boolean } | null = null;
function unitAt(x: number, y: number): HTMLElement | null {
  return (document.elementFromPoint(x, y) as HTMLElement | null)?.closest(".unit") as HTMLElement | null;
}
function ghostAt(x: number, y: number) {
  const gh = $("ghost");
  const r = gh.firstElementChild as HTMLElement;
  gh.style.transform = `translate(${x - r.offsetWidth / 2}px,${y - r.offsetHeight - 26}px)`; // 指の少し上にカード(実機と同じく指先が見える)
}
document.addEventListener("pointerdown", (e) => {
  const el = (e.target as HTMLElement).closest("#hand .card[data-i]") as HTMLElement | null;
  if (!el || !g || !canAct() || g.pending) return;
  drag = { i: Number(el.dataset.i), x0: e.clientX, y0: e.clientY, moved: false };
});
document.addEventListener("pointermove", (e) => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 12) return;
  if (!drag.moved) {
    drag.moved = true;
    if (sel !== drag.i) selectCard(drag.i);
    if (sel === null) { drag = null; return render(); }
    render();
    const side = g.active, c = g.players[side].hand[drag.i];
    $("ghost").innerHTML = cardFace(c.defId, c.owner, costText(side, drag.i));
    $("ghost").hidden = false;
    (document.querySelector(`#hand .card[data-i="${drag.i}"]`) as HTMLElement | null)?.style.setProperty("opacity", ".25");
  }
  ghostAt(e.clientX, e.clientY);
  for (const u of document.querySelectorAll(".unit.hov")) u.classList.remove("hov");
  const u = unitAt(e.clientX, e.clientY);
  if (u?.classList.contains("tgt")) u.classList.add("hov");
});
function endDrag(e: PointerEvent, cancel: boolean) {
  if (!drag) return;
  const d = drag;
  drag = null;
  $("ghost").hidden = true;
  if (!d.moved) { if (!cancel) tapCard(d.i); return; }
  if (cancel) return render();
  const cand = selActs();
  const u = unitAt(e.clientX, e.clientY);
  if (u?.classList.contains("tgt")) {
    const as = cand.filter((a) => aTarget(a) === Number(u.dataset.u));
    if (as.length === 1) return act(as[0]);
    return render();
  }
  const handTop = $("hand").getBoundingClientRect().top;
  const a = readyNoTarget(cand);
  if (a !== null && e.clientY < handTop - 10) return act(a);
  render(); // 選んだまま(選択肢・対象はタップで)
}
document.addEventListener("pointerup", (e) => endDrag(e, false));
document.addEventListener("pointercancel", (e) => endDrag(e, true));

// ---------- 画面の大きさ ----------
function sizes() {
  const w = innerWidth, h = innerHeight, land = w / h >= 4 / 3;
  const ch = land ? Math.min(84, Math.max(52, h * 0.17), (w - 260) / 7) : Math.min(84, (w - 20) / 5.3, h * 0.1);
  const fh = land ? Math.min(110, Math.max(40, h * 0.2), w * 0.09) : Math.min(120, w * 0.2, h * 0.12);
  document.documentElement.style.setProperty("--ch", `${Math.round(ch)}px`);
  document.documentElement.style.setProperty("--fh", `${Math.round(fh)}px`);
}
addEventListener("resize", () => { sizes(); if (g) render(); });

function setup() {
  sizes();
  const opts = PROTO_TEAMS.map((t, i) => `<option value="${i}">編成${i + 1}:${esc(t.chars.join("・"))}</option>`).join("") + `<option value="r">ランダム(登録済みの全キャラから)</option>`;
  $("teamA").innerHTML = opts;
  $("teamB").innerHTML = opts;
  ($("teamB") as HTMLSelectElement).value = "1";
  ($("ctlB") as HTMLSelectElement).value = "c";
  start();
}
setup();
