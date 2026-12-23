import Phaser from "phaser";
import "./style.css";
import { CAST, applyDisplayNames, callLabel } from "./game/group";
import {
  DEFAULT_GROUP_NAME,
  DEFAULT_GROUP_NAMES,
  loadStoredGroupName,
  saveGroupName,
} from "./game/groupName";
import { CANDLE_FORM_MS } from "./game/candleForm";
import { SessionEngine } from "./game/session";
import {
  canFill,
  feeOn,
  maxAffordableShares,
  maxBuyShares,
  maxOrderShares,
  maxSellShares,
  quotePrice,
  reverseOrderNote,
  wouldExceedPositionLimit,
} from "./game/market";
import { LOT_SIZE, MAX_ORDER_SHARES, MAX_SHARES, SHARE_STEP, type Action, type Guess, type SessionSnapshot } from "./game/types";
import { loadArtHook } from "./integrations/castArt";
import { createPlaceholderArt } from "./integrations/placeholderArt";
import type { ArtHook } from "./integrations/contracts";
import { createIexCatalog, IEX_ATTRIBUTION } from "./integrations/iexCatalog";
import { pickRandomDay } from "./integrations/placeholderData";
import { loadDialogueHook } from "./integrations/dialogueBank";
import { createPresentationEffects } from "./integrations/candleEffects";
import { createChartGame, type PlayScene } from "./scenes/PlayScene";
import { instrumentLabel, maskSessionDate, money, moneyExact, pctFromPnl, px, quotePx, quoteSize, shares, signed, signedExact } from "./ui/format";
import { chartLevels, lastVwap } from "./game/levels";
import { cutInEmotion } from "./game/emotion";
import { escapeCutInHtml, wrapCutInLineBy } from "./game/cutInWrap";
import { indicatorReadout, type IndicatorFlags } from "./ui/indicatorPane";
import {
  TOGGLE_ORDER,
  seriesForToggle,
  toggleAttr,
  toggleIsOn,
  type OverlayFlags,
} from "./ui/chartSeries";

const catalog = createIexCatalog();
const effects = createPresentationEffects();
let art: ArtHook = createPlaceholderArt();
const indicatorFlags: IndicatorFlags = { kd: false, rsi: false, macd: false };
const overlayFlags: OverlayFlags = { ma: true, levels: true, vwap: true, volume: true };

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("missing #app");

app.innerHTML = `
  <div class="phone">
    <header class="topbar">
      <div class="instrument hidden" id="instrument"></div>
      <div class="pill" id="phase-pill">大廳</div>
    </header>
    <section class="lobby" id="lobby">
      <div id="name-panel">
        <h1>幫你的群取名</h1>
        <p class="muted">第一次進來可以沿用預設名稱，也可以改成自己的名字。取名之後還要加入，才能開盤。</p>
        <div class="name-defaults" id="name-defaults"></div>
        <input id="name-input" maxlength="16" placeholder="輸入群組名稱" />
        <button class="primary" id="name-btn">使用這個名字</button>
      </div>
      <div id="join-panel" class="hidden">
        <h1 id="lobby-group-name"></h1>
        <p class="muted">加入這個群之後才能開始。第一版重播美股 IEX 歷史分鐘線，綠漲紅跌。群組成員會在盤中吐槽、接話、喊單。這不是真實下單，也不構成投資建議。</p>
        <p class="muted iex-note">${IEX_ATTRIBUTION} <a href="https://www.iex.io/legal/hist-data-terms" target="_blank" rel="noreferrer">IEX Historical Data Terms of Use</a></p>
        <div class="members" id="lobby-members"></div>
        <button class="primary" id="join-btn">加入這個群</button>
        <button class="primary hidden" id="start-btn">開始今日交易</button>
        <button class="ghost" id="rename-btn">改群名</button>
      </div>
      <section class="chat" id="lobby-chat"></section>
      <div class="notice" id="lobby-notice"></div>
    </section>
    <div id="play-ui" class="hidden">
      <div class="chart-stage">
        <div class="chart-wrap" id="chart"></div>
      </div>
      <div class="chart-tools" id="chart-tools">
        <button type="button" id="zoom-out" aria-label="縮小">−</button>
        <button type="button" id="zoom-in" aria-label="放大">+</button>
      </div>
      <div class="playback-bar hidden" id="playback-bar">
        <button type="button" id="speed-btn">1倍</button>
        <button type="button" id="flatten-btn">緊急平倉</button>
        <button type="button" class="primary" id="decide-btn">決定</button>
      </div>
      <div class="indicator-bar" id="indicator-bar"></div>
      <div class="indicator-readout hidden" id="indicator-readout"></div>
      <section class="stats" id="stats"></section>
      <section class="panel" id="tape-panel">
        <h2>成交</h2>
        <div id="tape"></div>
      </section>
      <section class="panel" id="calls-panel">
        <h2>群組喊單</h2>
        <div id="calls"></div>
      </section>
      <section class="chat" id="chat">
        <h2 id="chat-group"></h2>
        <div id="chat-lines"></div>
      </section>
      <div class="notice play-notice" id="play-notice"></div>
    </div>
    <section class="actions hidden" id="actions">
      <div class="decision-slash" aria-hidden="true"></div>
      <div class="muted" id="action-hint">這一瞬，方向看清了。</div>
      <div class="action-block" id="guess-block">
        <div class="action-label">預測方向</div>
        <div class="row" id="guess-row">
          <button class="up-btn" data-guess="up">看漲</button>
          <button class="flat-btn" data-guess="flat">看平</button>
          <button class="down-btn" data-guess="down">看跌</button>
        </div>
      </div>
      <div class="action-block" id="action-block">
        <div class="action-label">操作</div>
        <div class="qty-row" id="qty-row">
          <button type="button" id="qty-minus-50" data-step="-50">−50</button>
          <button type="button" id="qty-minus-10" data-step="-10">−10</button>
          <button type="button" id="qty-minus" data-step="-1" aria-label="減少股數">−</button>
          <div class="qty-readout">
            <b id="qty-value">10股</b>
            <small id="qty-amount">$0.00</small>
          </div>
          <button type="button" id="qty-plus" data-step="1" aria-label="增加股數">+</button>
          <button type="button" id="qty-plus-10" data-step="10">+10</button>
          <button type="button" id="qty-plus-50" data-step="50">+50</button>
        </div>
        <div class="qty-extra" id="qty-extra">
          <button type="button" id="qty-max">最大</button>
          <button type="button" id="qty-flatten">全部平倉</button>
        </div>
        <div class="row" id="action-row">
          <button class="wait" data-action="wait">等待</button>
          <button class="buy" data-action="buy"><span>買進</span><small>10股</small></button>
          <button class="sell" data-action="sell"><span>賣出</span><small>10股</small></button>
        </div>
        <div class="muted hidden" id="reverse-hint"></div>
      </div>
      <button class="think-chat hidden" id="see-chat-btn" type="button">看看大家的想法</button>
      <button class="primary hidden" id="continue-btn">看清了</button>
      <button class="primary hidden" id="day-end-btn">看完平倉，進入結算</button>
      <div class="notice" id="notice"></div>
    </section>
    <button class="think-again hidden" id="think-again-btn" type="button">讓我想想</button>
    <section class="result hidden" id="result"></section>
    <div id="thought-screen" class="thought-screen hidden" aria-live="polite"></div>
    <div id="moment-stage" class="moment-stage hidden" aria-live="polite"></div>
    <div id="candle-window" class="candle-window hidden" aria-hidden="true"></div>
  </div>
`;

const lobby = $("#lobby");
const playUi = $("#play-ui");
const actionsEl = $("#actions");
const resultEl = $("#result");
const thoughtEl = $("#thought-screen");
const chartEl = $("#chart");
const indicatorBar = $("#indicator-bar");
const indicatorReadoutEl = $("#indicator-readout");
const phasePill = $("#phase-pill");
const instrumentEl = $("#instrument");
const statsEl = $("#stats");
const tapeEl = $("#tape");
const chatGroupEl = $("#chat-group");
const chatLinesEl = $("#chat-lines");
const phoneNode = document.querySelector<HTMLElement>(".phone");
if (!phoneNode) throw new Error("missing .phone");
const phoneEl: HTMLElement = phoneNode;
const momentStage = $("#moment-stage");
const candleWindow = $("#candle-window");
const callsEl = $("#calls");
const noticeEl = $("#notice");
const lobbyNoticeEl = $("#lobby-notice");
const lobbyChatEl = $("#lobby-chat");
const hintEl = $("#action-hint");
const continueBtn = $("#continue-btn") as HTMLButtonElement;
const dayEndBtn = $("#day-end-btn") as HTMLButtonElement;
const qtyValue = $("#qty-value");
const qtyAmount = $("#qty-amount");
const qtyRow = $("#qty-row");
const qtyExtra = $("#qty-extra");
const reverseHint = $("#reverse-hint");
const playbackBar = $("#playback-bar");
const speedBtn = $("#speed-btn") as HTMLButtonElement;
const flattenBtn = $("#flatten-btn") as HTMLButtonElement;
const decideBtn = $("#decide-btn") as HTMLButtonElement;
const playNoticeEl = $("#play-notice");
const startBtn = $("#start-btn") as HTMLButtonElement;
const joinBtn = $("#join-btn") as HTMLButtonElement;
const nameBtn = $("#name-btn") as HTMLButtonElement;
const renameBtn = $("#rename-btn") as HTMLButtonElement;
const nameInput = $("#name-input") as HTMLInputElement;
const namePanel = $("#name-panel");
const joinPanel = $("#join-panel");
const guessRow = $("#guess-row");
const actionRow = $("#action-row");
const guessBlock = $("#guess-block");
const actionBlock = $("#action-block");
const seeChatBtn = $("#see-chat-btn") as HTMLButtonElement;
const thinkAgainBtn = $("#think-again-btn") as HTMLButtonElement;

let chart: { game: Phaser.Game; scene: PlayScene } | null = null;
let renaming = false;
let hesitationTimer: ReturnType<typeof setTimeout> | null = null;
let engine: SessionEngine;
let decisionView: "decide" | "chat" = "decide";
let lastPhase: SessionSnapshot["phase"] | null = null;
let orderQty = LOT_SIZE;
let selectedCandleIndex: number | null = null;

function $(selector: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`missing ${selector}`);
  return el;
}

function portrait(id: string): string {
  const src = art.imageFor?.(id);
  if (src) {
    return `<img class="avatar portrait-img" src="${src}" alt="" />`;
  }
  const artInfo = art.portraitFor(id);
  return `<div class="avatar" style="background:hsl(${artInfo.hue} 70% 62%)">${artInfo.label}</div>`;
}

function renderNameDefaults(): void {
  $("#name-defaults").innerHTML = DEFAULT_GROUP_NAMES.map(
    (name) => `<button type="button" class="chip" data-default-name="${name}">${name}</button>`,
  ).join("");
}

function renderLobby(snapshot: SessionSnapshot): void {
  const needsName = !snapshot.named || renaming;
  namePanel.classList.toggle("hidden", !needsName);
  joinPanel.classList.toggle("hidden", needsName);
  if (!needsName) {
    $("#lobby-group-name").textContent = snapshot.groupName;
    $("#lobby-members").innerHTML = [
      { id: "player", name: "你" },
      ...CAST.map((member) => ({ id: member.id, name: member.name })),
    ]
      .map(
        (member) =>
          `<div class="member">${portrait(member.id)}<div>${member.name}</div></div>`,
      )
      .join("");
    joinBtn.classList.toggle("hidden", snapshot.joined);
    startBtn.classList.toggle("hidden", !snapshot.joined);
  }
  lobbyNoticeEl.textContent = snapshot.notice ?? "";
  lobbyChatEl.innerHTML = snapshot.comments
    .slice(-3)
    .map(
      (line) =>
        `<div class="line">${portrait(line.speakerId)}<div><b>${line.speakerName}</b> ${line.text}</div></div>`,
    )
    .join("");
}

function ensureChart(): void {
  if (chart) return;
  chart = createChartGame(chartEl, effects);
  let fx = chartEl.querySelector<HTMLCanvasElement>("canvas.chart-fx");
  if (!fx) {
    fx = document.createElement("canvas");
    fx.className = "chart-fx";
    chartEl.appendChild(fx);
  }
  chart.scene.setFxCanvas(fx);
  chart.scene.setOverlays(overlayFlags);
  chart.scene.setIndicators(indicatorFlags);
  chart.scene.setOnSelect((index) => {
    selectedCandleIndex = index;
    const snapshot = engine.snapshot();
    renderTape(snapshot);
    renderIndicators(snapshot);
  });
}

function resetChart(): void {
  chart?.game.destroy(true);
  chart = null;
  chartEl.replaceChildren();
  selectedCandleIndex = null;
}

function chartCandles(snapshot: SessionSnapshot): SessionSnapshot["revealed"] {
  return [...snapshot.priorCandles, ...snapshot.revealed];
}

function inspectedCandle(snapshot: SessionSnapshot): SessionSnapshot["playingCandle"] {
  const candles = chartCandles(snapshot);
  if (selectedCandleIndex != null && candles[selectedCandleIndex]) {
    return candles[selectedCandleIndex]!;
  }
  return liveCandle(snapshot);
}

function liveCandle(snapshot: SessionSnapshot): SessionSnapshot["playingCandle"] {
  return snapshot.playingCandle ?? snapshot.revealed[snapshot.revealed.length - 1] ?? null;
}

function sessionVolume(snapshot: SessionSnapshot, throughIndex?: number): number {
  const candles = chartCandles(snapshot);
  const end = throughIndex == null ? candles.length - 1 : throughIndex;
  const selected = candles[end];
  if (!selected) return snapshot.revealed.reduce((sum, candle) => sum + candle.v, 0);
  const prior = end < snapshot.priorCandles.length;
  const pool = prior ? snapshot.priorCandles : snapshot.revealed;
  const localEnd = prior ? end : end - snapshot.priorCandles.length;
  return pool.slice(0, localEnd + 1).reduce((sum, candle) => sum + candle.v, 0);
}

function seriesChip(name: string, color: string): string {
  return `<span class="series-chip" style="color:${color}">${name}</span>`;
}

function renderToggleBar(): void {
  indicatorBar.innerHTML = TOGGLE_ORDER.map((toggle) => {
    const on = toggleIsOn(toggle, overlayFlags, indicatorFlags);
    const chips = seriesForToggle(toggle)
      .map((series) => seriesChip(series.name, series.color))
      .join("");
    return `<button type="button" ${toggleAttr(toggle)} aria-pressed="${on ? "true" : "false"}" class="${on ? "on" : ""}">${chips}</button>`;
  }).join("");
}

function renderIndicators(snapshot: SessionSnapshot): void {
  const anyOn = indicatorFlags.kd || indicatorFlags.rsi || indicatorFlags.macd;
  phoneEl.classList.toggle("indicator-on", anyOn);
  indicatorReadoutEl.classList.toggle("hidden", !anyOn);
  chart?.scene.setIndicators(indicatorFlags);
  renderToggleBar();
  chartEl.dataset.indicators = (["kd", "rsi", "macd"] as const)
    .filter((key) => indicatorFlags[key])
    .join(",");
  if (!anyOn) {
    indicatorReadoutEl.textContent = "";
    return;
  }
  const history = snapshot.indicatorCandles.length ? snapshot.indicatorCandles : snapshot.revealed;
  const selected = selectedCandleIndex;
  if (selected != null && history[selected]) {
    indicatorReadoutEl.textContent = indicatorReadout(history.slice(0, selected + 1), indicatorFlags);
    return;
  }
  indicatorReadoutEl.textContent = indicatorReadout(history, indicatorFlags);
}

function renderStats(snapshot: SessionSnapshot): void {
  const pos =
    snapshot.position > 0 ? "多單" : snapshot.position < 0 ? "空單" : "空手";
  const pnlClass = snapshot.unrealized > 0 ? "up" : snapshot.unrealized < 0 ? "down" : "";
  const posQty = snapshot.position === 0 ? pos : `${pos} ${Math.abs(snapshot.position)}股`;
  statsEl.innerHTML = `
    <div class="stat"><span class="muted">最新</span><b>${px(snapshot.lastPrice)}</b></div>
    <div class="stat"><span class="muted">權益</span><b>${money(snapshot.equity)}</b></div>
    <div class="stat stat-focus"><span>持倉 · ${posQty}</span><b class="${pnlClass}">${signed(snapshot.unrealized)}</b></div>
    <div class="stat"><span class="muted">現金</span><b>${money(snapshot.cash)}</b></div>
    <div class="stat"><span class="muted">手續費</span><b>${moneyExact(snapshot.feesPaid)}</b></div>
  `;
}

function renderTape(snapshot: SessionSnapshot): void {
  const candle = inspectedCandle(snapshot);
  if (!candle) {
    tapeEl.className = "muted";
    tapeEl.textContent = "開盤後顯示這一根的時間、開高低收、成交量與最佳買賣價。點一根K線可看該根資料。";
    return;
  }
  const candles = chartCandles(snapshot);
  const index =
    selectedCandleIndex != null && candles[selectedCandleIndex]
      ? selectedCandleIndex
      : Math.max(0, candles.length - 1);
  const priorSelected = index < snapshot.priorCandles.length;
  const dayBars = priorSelected
    ? snapshot.priorCandles.slice(0, index + 1)
    : snapshot.revealed.slice(0, index - snapshot.priorCandles.length + 1);
  const levels = chartLevels(priorSelected ? [] : snapshot.priorCandles, dayBars);
  const changePct = candle.o === 0 ? 0 : (candle.c - candle.o) / candle.o;
  const cls = changePct > 0 ? "up" : changePct < 0 ? "down" : "";
  const vwap = lastVwap(dayBars);
  tapeEl.className = "tape";
  tapeEl.dataset.candleIndex = String(index);
  tapeEl.dataset.candleTime = candle.t;
  tapeEl.innerHTML = `
    <div>時間<br><b>${candle.t}</b></div>
    <div>開<br><b>${px(candle.o)}</b></div>
    <div>高<br><b>${px(candle.h)}</b></div>
    <div>低<br><b>${px(candle.l)}</b></div>
    <div>收<br><b class="${cls}">${px(candle.c)}</b></div>
    <div>量<br><b>${shares(candle.v)}</b></div>
    <div>筆數<br><b>${quoteSize(candle.tradeCount)}</b></div>
    <div>累計量<br><b>${shares(sessionVolume(snapshot, index))}</b></div>
    <div>VWAP<br><b>${vwap == null ? "—" : px(vwap)}</b></div>
    <div>${priorSelected ? "昨高" : "今高"}<br><b>${levels.session ? px(levels.session.high) : "—"}</b></div>
    <div>${priorSelected ? "昨低" : "今低"}<br><b>${levels.session ? px(levels.session.low) : "—"}</b></div>
    <div>昨收<br><b>${snapshot.priorCandles.length ? px(snapshot.priorCandles[snapshot.priorCandles.length - 1]!.c) : "—"}</b></div>
    <div class="quote-bid">買價<br><b>${quotePx(candle.bid)}</b></div>
    <div class="quote-ask">賣價<br><b>${quotePx(candle.ask)}</b></div>
    <div class="quote-bid">買量<br><b>${quoteSize(candle.bidSize)}</b></div>
    <div class="quote-ask">賣量<br><b>${quoteSize(candle.askSize)}</b></div>
  `;
}

const PHASE_LABEL: Record<SessionSnapshot["phase"], string> = {
  lobby: "大廳",
  playback: "播放",
  reveal: "揭示",
  decision: "決策",
  day_end: "收盤",
  settlement: "結算",
  ranking: "排名",
  thought: "心聲",
  result: "結算",
};

function renderCalls(snapshot: SessionSnapshot): void {
  if (!snapshot.calls.length) {
    callsEl.className = "muted";
    callsEl.textContent = "成員會亮出自己的喊單。這是評論，不是下單指令。";
    return;
  }
  callsEl.className = "calls";
  callsEl.innerHTML = snapshot.calls
    .map(
      (call) =>
        `<div class="call">${portrait(call.memberId)}<div><b>${call.name}</b> · ${call.styleLabel}<br>${callLabel(call.call)}</div></div>`,
    )
    .join("");
}

let candleTrack = 0;

function syncChartLayout(): void {
  chart?.scene.relayout();
  requestAnimationFrame(() => {
    chart?.scene.relayout();
    placeMovingCandle();
  });
}

function trackMovingCandle(): void {
  cancelAnimationFrame(candleTrack);
  const tick = () => {
    if (!phoneEl.classList.contains("moment-live")) return;
    placeMovingCandle();
    candleTrack = requestAnimationFrame(tick);
  };
  placeMovingCandle();
  candleTrack = requestAnimationFrame(tick);
}

function holeClip(
  box: DOMRect,
  phoneRect: DOMRect,
  holeLeft: number,
  holeTop: number,
  holeRight: number,
  holeBottom: number,
): string {
  const left = holeLeft - (box.left - phoneRect.left);
  const top = holeTop - (box.top - phoneRect.top);
  const right = holeRight - (box.left - phoneRect.left);
  const bottom = holeBottom - (box.top - phoneRect.top);
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px ${top}px)`;
}

function cutInLineFits(line: HTMLElement, copy: HTMLElement, text: string): boolean {
  const width = copy.clientWidth || 320;
  const style = getComputedStyle(line);
  const probe = document.createElement("span");
  probe.textContent = text;
  probe.style.cssText = [
    "position:absolute",
    "visibility:hidden",
    "white-space:nowrap",
    "pointer-events:none",
    `font:${style.font}`,
    `letter-spacing:${style.letterSpacing}`,
    `font-style:${style.fontStyle}`,
    `font-weight:${style.fontWeight}`,
  ].join(";");
  document.body.appendChild(probe);
  const fits = probe.offsetWidth <= width;
  probe.remove();
  return fits;
}

function renderCutInLine(text: string): string {
  const line = momentStage.querySelector<HTMLElement>(".moment-line");
  const copy = momentStage.querySelector<HTMLElement>(".moment-copy");
  const fits = line && copy ? (part: string) => cutInLineFits(line, copy, part) : (part: string) => part.length <= 12;
  return wrapCutInLineBy(text, fits)
    .map((part) => `<span class="moment-phrase">${escapeCutInHtml(part)}</span>`)
    .join("");
}

function placeCutInCopy(): void {
  const copy = momentStage.querySelector<HTMLElement>(".moment-copy");
  const line = momentStage.querySelector<HTMLElement>(".moment-line");
  if (!copy) return;
  copy.style.left = "16px";
  copy.style.right = "16px";
  copy.style.top = "auto";
  copy.style.bottom = "168px";
  copy.style.textAlign = "left";
  if (line?.dataset.raw) line.innerHTML = renderCutInLine(line.dataset.raw);
}

function placeMovingCandle(): void {
  const live = phoneEl.classList.contains("moment-live");
  const frame = live ? chart?.scene.latestCandleFrame() : null;
  const action = momentStage.querySelector<HTMLElement>(".moment-action");
  if (!live || !frame) {
    chartEl.style.clipPath = "";
    momentStage.style.clipPath = "";
    if (action) action.style.clipPath = "";
    candleWindow.classList.add("hidden");
    return;
  }
  chartEl.style.clipPath = "";
  const chartRect = chartEl.getBoundingClientRect();
  const phoneRect = phoneEl.getBoundingClientRect();
  const left = chartRect.left - phoneRect.left + frame.x;
  const top = chartRect.top - phoneRect.top + frame.y;
  candleWindow.classList.remove("hidden");
  candleWindow.style.left = `${left}px`;
  candleWindow.style.top = `${top}px`;
  candleWindow.style.width = `${frame.width}px`;
  candleWindow.style.height = `${frame.height}px`;
  const holeLeft = Math.max(0, left - 2);
  const holeTop = Math.max(0, top - 2);
  const holeRight = Math.min(phoneRect.width, left + frame.width + 2);
  const holeBottom = Math.min(phoneRect.height, top + frame.height + 2);
  momentStage.style.clipPath = holeClip(
    momentStage.getBoundingClientRect(),
    phoneRect,
    holeLeft,
    holeTop,
    holeRight,
    holeBottom,
  );
  if (action) {
    action.style.clipPath = holeClip(
      action.getBoundingClientRect(),
      phoneRect,
      holeLeft,
      holeTop,
      holeRight,
      holeBottom,
    );
  }
  placeCutInCopy();
}

function renderMoment(snapshot: SessionSnapshot): void {
  const beat = snapshot.reaction;
  const live = Boolean(beat) && snapshot.phase === "playback";
  phoneEl.classList.toggle("moment-live", live);
  chartEl.classList.toggle("chart-focus", live);
  if (!beat || !live) {
    momentStage.classList.add("hidden");
    momentStage.innerHTML = "";
    delete momentStage.dataset.emotion;
    cancelAnimationFrame(candleTrack);
    syncChartLayout();
    return;
  }
  const lead = beat.lines[0];
  const speakerId = lead?.speakerId ?? "guan";
  const emotion = cutInEmotion(lead, beat.kind);
  const actionSrc = art.actionImageFor?.(speakerId, beat.kind) ?? art.imageFor?.(speakerId);
  const fallback = art.portraitFor(speakerId);
  momentStage.className = `moment-stage moment-${beat.kind} emotion-${emotion}`;
  momentStage.dataset.emotion = emotion;
  momentStage.innerHTML = `
    <div class="moment-burst" aria-hidden="true"></div>
    ${
      actionSrc
        ? `<img class="moment-action" src="${actionSrc}" alt="" />`
        : `<div class="moment-action fallback" style="background:hsl(${fallback.hue} 70% 42%)">${fallback.label}</div>`
    }
    <div class="moment-copy">
      <div class="moment-kind">${beat.label}</div>
      <div class="moment-group">${beat.groupName}</div>
      <div class="moment-speaker">${lead?.speakerName ?? "群組"} · ${beat.reaction}</div>
      ${lead ? `<p class="moment-line" data-raw="${escapeCutInHtml(lead.text)}">${escapeCutInHtml(lead.text)}</p>` : ""}
    </div>
  `;
  const image = momentStage.querySelector<HTMLImageElement>("img.moment-action");
  if (image) {
    image.addEventListener("error", () => {
      const fallbackSrc = art.imageFor?.(speakerId);
      if (fallbackSrc && image.src !== fallbackSrc) image.src = fallbackSrc;
    });
  }
  placeCutInCopy();
  syncChartLayout();
  trackMovingCandle();
}

function renderChat(snapshot: SessionSnapshot): void {
  const closeLines =
    snapshot.phase === "day_end"
      ? snapshot.comments.filter((line) => line.text.includes("收盤強制平倉"))
      : [];
  const viewingChat = snapshot.phase === "decision" && decisionView === "chat";
  const lines = closeLines.length ? closeLines : snapshot.comments;
  chatGroupEl.textContent = snapshot.groupName;
  const callLines = viewingChat
    ? snapshot.calls
        .map(
          (call) =>
            `<div class="line call-line">${portrait(call.memberId)}<div><b>${call.name}</b> · ${call.styleLabel} · ${callLabel(call.call)}</div></div>`,
        )
        .join("")
    : "";
  const stickToBottom =
    chatLinesEl.scrollHeight - chatLinesEl.scrollTop - chatLinesEl.clientHeight < 28;
  chatLinesEl.innerHTML =
    callLines +
    lines
      .map(
        (line) =>
          `<div class="line">${portrait(line.speakerId)}<div><b>${line.speakerName}</b> ${line.text}</div></div>`,
      )
      .join("");
  if (stickToBottom || snapshot.phase === "day_end") {
    chatLinesEl.scrollTop = chatLinesEl.scrollHeight;
  }
}

function renderPlayback(snapshot: SessionSnapshot): void {
  const playing = snapshot.phase === "playback";
  playbackBar.classList.toggle("hidden", !playing);
  speedBtn.textContent = snapshot.playbackSpeed >= 4 ? "4倍" : "1倍";
  flattenBtn.toggleAttribute("disabled", snapshot.position === 0);
  decideBtn.toggleAttribute("disabled", !playing || snapshot.revealed.length === 0);
}

function qtyCap(snapshot: SessionSnapshot): number {
  return Math.min(MAX_ORDER_SHARES, Math.max(MAX_SHARES, maxOrderShares(snapshot.position, MAX_SHARES)));
}

function adjustQty(step: number, snapshot: SessionSnapshot): void {
  orderQty = Math.max(SHARE_STEP, Math.min(qtyCap(snapshot), orderQty + step));
  render(snapshot);
}

function holdStep(button: HTMLButtonElement, snapshot: () => SessionSnapshot): void {
  const step = Number(button.getAttribute("data-step"));
  if (!step) return;
  let delay = 280;
  let ticks = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    button.removeEventListener("pointerup", stop);
    button.removeEventListener("pointerleave", stop);
    button.removeEventListener("pointercancel", stop);
  };
  const tick = () => {
    ticks += 1;
    const burst = ticks > 8 ? step * 10 : ticks > 4 ? step * 4 : step;
    adjustQty(burst, snapshot());
    delay = Math.max(45, delay - 28);
    timer = setTimeout(tick, delay);
  };
  button.addEventListener("pointerup", stop);
  button.addEventListener("pointerleave", stop);
  button.addEventListener("pointercancel", stop);
  timer = setTimeout(tick, delay);
}

function setDecisionEnabled(snapshot: SessionSnapshot): void {
  const deciding = snapshot.phase === "decision";
  const revealing = snapshot.phase === "reveal";
  const last =
    !!snapshot.day &&
    snapshot.segmentIndex >= snapshot.day.segments.length - 1;

  guessBlock.classList.toggle("hidden", !deciding);
  actionBlock.classList.toggle("hidden", !deciding);
  guessRow.querySelectorAll("button").forEach((button) => {
    const guess = button.getAttribute("data-guess") as Guess;
    button.toggleAttribute("disabled", !deciding);
    button.classList.toggle("selected", snapshot.pendingGuess === guess);
  });
  actionRow.querySelectorAll("button").forEach((button) => {
    const action = button.getAttribute("data-action") as Action | null;
    const quote = snapshot.revealed.at(-1);
    const price = action === "buy" ? quotePrice(quote, "buy") : quotePrice(quote, "sell");
    const blocked =
      deciding &&
      (action === "buy" || action === "sell") &&
      (wouldExceedPositionLimit(snapshot.position, action, orderQty, MAX_SHARES) ||
        !canFill(snapshot.cash, snapshot.position, action, orderQty, price, MAX_SHARES));
    button.toggleAttribute("disabled", !deciding || blocked);
  });

  continueBtn.classList.toggle("hidden", !revealing);
  continueBtn.textContent = last ? "看清了，進入收盤" : "看清了";
  decideBtn.classList.toggle("hidden", snapshot.phase !== "playback");
  dayEndBtn.classList.toggle("hidden", snapshot.phase !== "day_end");
  seeChatBtn.classList.toggle("hidden", !deciding);
  qtyRow.classList.toggle("hidden", !deciding);
  qtyExtra.classList.toggle("hidden", !deciding);

  const liveQuote = snapshot.revealed.at(-1);
  const buyPx = quotePrice(liveQuote, "buy");
  const sellPx = quotePrice(liveQuote, "sell");
  const fee = feeOn(orderQty);
  const amount = moneyExact(orderQty * (snapshot.lastPrice || buyPx));
  qtyValue.textContent = `${orderQty}股`;
  qtyAmount.textContent = `${amount} · 手續費 ${moneyExact(fee)}`;
  const cap = qtyCap(snapshot);
  qtyRow.querySelectorAll("button").forEach((button) => {
    const step = Number(button.getAttribute("data-step"));
    const next = orderQty + step;
    button.toggleAttribute("disabled", !deciding || next < SHARE_STEP || next > cap);
  });
  const buyMax = maxBuyShares(snapshot.cash, snapshot.position, buyPx, MAX_SHARES);
  const sellMax = maxSellShares(snapshot.cash, snapshot.position, sellPx, MAX_SHARES);
  const eitherMax = Math.max(buyMax, sellMax);
  const maxBtn = $("#qty-max") as HTMLButtonElement;
  const flattenQtyBtn = $("#qty-flatten") as HTMLButtonElement;
  maxBtn.toggleAttribute("disabled", !deciding || eitherMax <= 0 || orderQty >= eitherMax);
  flattenQtyBtn.toggleAttribute("disabled", !deciding || snapshot.position === 0);
  const buyReverse = reverseOrderNote(snapshot.position, "buy", orderQty);
  const sellReverse = reverseOrderNote(snapshot.position, "sell", orderQty);
  const buyBtn = actionRow.querySelector<HTMLButtonElement>('[data-action="buy"]');
  const sellBtn = actionRow.querySelector<HTMLButtonElement>('[data-action="sell"]');
  if (buyBtn) {
    buyBtn.innerHTML = `<span>買進</span><small>${orderQty}股 · ${px(buyPx)} · ${moneyExact(orderQty * buyPx)} · 手續費 ${moneyExact(fee)}${buyReverse ? ` · ${buyReverse}` : ""}</small>`;
  }
  if (sellBtn) {
    sellBtn.innerHTML = `<span>賣出</span><small>${orderQty}股 · ${px(sellPx)} · ${moneyExact(orderQty * sellPx)} · 手續費 ${moneyExact(fee)}${sellReverse ? ` · ${sellReverse}` : ""}</small>`;
  }
  const reverseText = [buyReverse && `買進將${buyReverse}`, sellReverse && `賣出將${sellReverse}`]
    .filter(Boolean)
    .join("。");
  reverseHint.textContent = reverseText;
  reverseHint.classList.toggle("hidden", !deciding || !reverseText);

  if (snapshot.phase === "reveal") {
    hintEl.textContent = snapshot.guessResult
      ? snapshot.guessResult.hit
        ? "這段方向猜對了。"
        : "這段方向猜錯了。"
      : "這一瞬看清了。";
  }
  else if (snapshot.phase === "decision") {
    hintEl.textContent = snapshot.pendingGuess
      ? reverseText
        ? reverseText
        : "看清了。現在決定等待、買進或賣出。"
      : "這一瞬，方向看清了。";
  } else if (snapshot.phase === "day_end") {
    hintEl.textContent = snapshot.notice ?? "收盤了。先看群組裡的平倉單。";
  } else hintEl.textContent = "";
  hintEl.classList.toggle(
    "hidden",
    snapshot.phase !== "reveal" && snapshot.phase !== "decision" && snapshot.phase !== "day_end",
  );
}

function resultSource(snapshot: SessionSnapshot): string {
  const result = snapshot.result;
  if (!result) return "";
  return result.source === "placeholder"
    ? "非正式歷史資料"
    : `IEX 歷史重播 · ${playInstrument(snapshot)}。${IEX_ATTRIBUTION.replace(/\.$/, "")}`;
}

function renderSettlement(snapshot: SessionSnapshot): void {
  const result = snapshot.result;
  if (!result) return;
  resultEl.innerHTML = `
    <h1>${snapshot.groupName} · ${playInstrument(snapshot)} · 收盤結算 · ${result.grade}</h1>
    <p>總分 <b>${result.score}</b>　損益 <b class="${result.pnl >= 0 ? "up" : "down"}">${signedExact(result.pnl)}</b>（${pctFromPnl(result.pnl, result.startCash)}）</p>
    <p>預測命中 ${result.guessHits} / ${result.guessTotal}　紀律 ${result.discipline}</p>
    <div class="settlement-log" id="settlement-log">
      ${snapshot.settlementLines
        .map(
          (line) =>
            `<div class="line">${portrait(line.speakerId)}<div><b>${line.speakerName}</b> ${line.text}</div></div>`,
        )
        .join("")}
    </div>
    <p class="muted">${resultSource(snapshot)}。收盤後持倉已依規則處理。</p>
    <button class="primary" id="ranking-btn">看群組排名</button>
  `;
  $("#ranking-btn").addEventListener("click", () => {
    engine.continueFromSettlement();
  });
  fitSettlementLog();
}

function fitSettlementLog(): void {
  const log = document.querySelector<HTMLElement>("#settlement-log");
  if (!log) return;
  log.style.maxHeight = "";
  const lines = [...log.querySelectorAll<HTMLElement>(".line")];
  if (!lines.length) return;
  const logBox = log.getBoundingClientRect();
  let lastFullBottom = logBox.top;
  for (const line of lines) {
    const box = line.getBoundingClientRect();
    if (box.bottom <= logBox.bottom + 0.5) {
      lastFullBottom = box.bottom;
      continue;
    }
    break;
  }
  const fitted = Math.max(0, lastFullBottom - logBox.top);
  if (fitted > 0 && fitted < log.clientHeight - 0.5) {
    log.style.maxHeight = `${fitted}px`;
  }
}

function renderRanking(snapshot: SessionSnapshot): void {
  const result = snapshot.result;
  if (!result) return;
  resultEl.innerHTML = `
    <h1>${snapshot.groupName} · ${playInstrument(snapshot)} · 群組排名</h1>
    <p class="muted">依今日損益排列。這不是下單建議。</p>
    <table class="board" id="ranking-board">
      ${result.board
        .map(
          (row, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>${row.name}</td>
          <td class="${row.pnl >= 0 ? "up" : "down"}">${signedExact(row.pnl)}</td>
        </tr>`,
        )
        .join("")}
    </table>
    <button class="primary" id="thought-btn">繼續</button>
  `;
  $("#thought-btn").addEventListener("click", () => {
    engine.continueFromRanking();
  });
}

function renderThought(snapshot: SessionSnapshot): void {
  thoughtEl.innerHTML = `
    <p class="thought-line" id="thought-line">${snapshot.innerThought ?? ""}</p>
    <button class="primary" id="next-day-btn">再來一局</button>
  `;
  $("#next-day-btn").addEventListener("click", () => {
    void startNextDay();
  });
}

async function startNextDay(): Promise<void> {
  const days = await catalog.listDays();
  const currentId = engine.snapshot().day?.id;
  const pool = days.filter((day) => day.id !== currentId);
  resetChart();
  engine.startDay(pickRandomDay(pool.length ? pool : days));
  requestAnimationFrame(() => {
    chart?.scene.relayout();
  });
}

function armHesitation(snapshot: SessionSnapshot): void {
  if (hesitationTimer) {
    clearTimeout(hesitationTimer);
    hesitationTimer = null;
  }
  if (snapshot.phase !== "decision") return;
  hesitationTimer = setTimeout(() => engine.noteHesitation(), 2800);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function playInstrument(snapshot: SessionSnapshot): string {
  if (!snapshot.day) return "美股";
  return instrumentLabel(snapshot.day.symbol, snapshot.day.companyName) || snapshot.day.symbol;
}

function renderInstrument(snapshot: SessionSnapshot): void {
  const inPlay = snapshot.phase !== "lobby" && Boolean(snapshot.day);
  instrumentEl.classList.toggle("hidden", !inPlay);
  if (!inPlay || !snapshot.day) {
    instrumentEl.replaceChildren();
    return;
  }
  const company = snapshot.day.companyName?.trim();
  const maskedDate = maskSessionDate(snapshot.day.sessionDate);
  instrumentEl.innerHTML = `
    <strong>${escapeHtml(snapshot.day.symbol)}</strong>
    ${company ? `<span>${escapeHtml(company)}</span>` : ""}
    ${maskedDate ? `<span>${escapeHtml(maskedDate)}</span>` : ""}
    ${snapshot.sessionClock ? `<span class="clock">${escapeHtml(snapshot.sessionClock)}</span>` : ""}
    ${snapshot.remainingToSettle ? `<span class="remain">${escapeHtml(snapshot.remainingToSettle)}</span>` : ""}
  `;
}

function render(snapshot: SessionSnapshot): void {
  const inPlayHeader = snapshot.phase !== "lobby" && Boolean(snapshot.day);
  phasePill.classList.toggle("hidden", inPlayHeader);
  if (!inPlayHeader) {
    phasePill.textContent = PHASE_LABEL[snapshot.phase] ?? "大廳";
  }
  renderInstrument(snapshot);

  if (snapshot.phase === "decision" && lastPhase !== "decision") decisionView = "decide";
  if (snapshot.phase !== "decision") decisionView = "decide";
  lastPhase = snapshot.phase;

  const inLobby = snapshot.phase === "lobby";
  const inSettlement = snapshot.phase === "settlement" || snapshot.phase === "result";
  const inRanking = snapshot.phase === "ranking";
  const inThought = snapshot.phase === "thought";
  const inClose = inSettlement || inRanking || inThought;
  lobby.classList.toggle("hidden", !inLobby);
  playUi.classList.toggle("hidden", inLobby || inClose);
  const waitingForPlayer =
    snapshot.phase === "reveal" || snapshot.phase === "decision" || snapshot.phase === "day_end";
  const playingTape = snapshot.phase === "playback";
  const deciding = snapshot.phase === "decision";
  const viewingChat = deciding && decisionView === "chat";
  actionsEl.classList.toggle("hidden", inLobby || inClose || !waitingForPlayer || viewingChat);
  thinkAgainBtn.classList.toggle("hidden", !viewingChat);
  resultEl.classList.toggle("hidden", !(inSettlement || inRanking));
  resultEl.classList.toggle("settlement-live", inSettlement);
  thoughtEl.classList.toggle("hidden", !inThought);
  phoneEl.classList.toggle("thought-live", inThought);
  phoneEl.classList.toggle("decision-live", waitingForPlayer);
  phoneEl.classList.toggle("decision-anime", deciding);
  phoneEl.classList.toggle("decision-chat", viewingChat);
  phoneEl.classList.toggle("day-end-live", snapshot.phase === "day_end");
  phoneEl.classList.toggle("playback-live", playingTape);
  const oscOn = indicatorFlags.kd || indicatorFlags.rsi || indicatorFlags.macd;
  phoneEl.classList.toggle("osc-on", oscOn);
  phoneEl.dataset.osc = String(Number(indicatorFlags.kd) + Number(indicatorFlags.rsi) + Number(indicatorFlags.macd));

  if (inLobby) {
    renderLobby(snapshot);
    return;
  }
  if (inSettlement) {
    renderSettlement(snapshot);
    return;
  }
  if (inRanking) {
    renderRanking(snapshot);
    return;
  }
  if (inThought) {
    renderThought(snapshot);
    return;
  }

  ensureChart();
  chart?.scene.relayout();
  chart?.scene.setOverlays(overlayFlags);
  chart?.scene.setIndicators(indicatorFlags);
  chart?.scene.applySnapshot(snapshot);
  selectedCandleIndex = chart?.scene.selectedCandleIndex() ?? selectedCandleIndex;
  chartEl.dataset.forecast = snapshot.forecast?.guess ?? "";
  chartEl.dataset.overlays = (["ma", "levels", "vwap", "volume"] as const)
    .filter((key) => overlayFlags[key])
    .join(",");
  chartEl.dataset.levelLabels = (chart?.scene.chartLevelLabels() ?? [])
    .map((label) => label.text)
    .join("|");
  renderMoment(snapshot);
  renderIndicators(snapshot);
  renderStats(snapshot);
  renderTape(snapshot);
  renderCalls(snapshot);
  renderChat(snapshot);
  renderPlayback(snapshot);
  setDecisionEnabled(snapshot);
  noticeEl.textContent = snapshot.notice ?? "";
  playNoticeEl.textContent = snapshot.phase === "playback" ? snapshot.notice ?? "" : "";
  armHesitation(snapshot);
}

function preloadActionArt(): void {
  for (const member of CAST) {
    for (const kind of ["breakout", "reversal", "stall"] as const) {
      const src = art.actionImageFor?.(member.id, kind);
      if (!src) continue;
      const image = new Image();
      image.src = src;
    }
  }
}

async function boot(): Promise<void> {
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (orientation: string) => Promise<void>;
  };
  void orientation.lock?.("portrait").catch(() => undefined);
  try {
    art = await loadArtHook();
    const displayNames = art.displayNames?.() ?? {};
    applyDisplayNames(displayNames);
    preloadActionArt();
    const dialogue = await loadDialogueHook(Math.random, displayNames);
    engine = new SessionEngine({
      dialogue,
      candleMs: CANDLE_FORM_MS,
      groupName: loadStoredGroupName(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "素材載入失敗";
    lobbyNoticeEl.textContent = message;
    throw error;
  }

  renderNameDefaults();
  nameInput.value = engine.snapshot().groupName || DEFAULT_GROUP_NAME;

  $("#name-defaults").addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    const name = button?.getAttribute("data-default-name");
    if (!name) return;
    nameInput.value = name;
  });

  nameBtn.addEventListener("click", () => {
    if (!engine.nameGroup(nameInput.value)) return;
    saveGroupName(nameInput.value);
    renaming = false;
  });

  joinBtn.addEventListener("click", () => {
    engine.joinGroup();
  });

  renameBtn.addEventListener("click", () => {
    renaming = true;
    nameInput.value = engine.snapshot().groupName || DEFAULT_GROUP_NAME;
    render(engine.snapshot());
  });

  startBtn.addEventListener("click", async () => {
    startBtn.disabled = true;
    try {
      const days = await catalog.listDays();
      engine.startDay(pickRandomDay(days));
    } catch (error) {
      noticeEl.textContent = error instanceof Error ? error.message : "行情載入失敗";
    } finally {
      startBtn.disabled = false;
    }
  });

  continueBtn.addEventListener("click", () => engine.continueFromReveal());
  dayEndBtn.addEventListener("click", () => engine.continueFromDayEnd());

  qtyRow.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    const step = Number(button?.getAttribute("data-step"));
    if (!step) return;
    adjustQty(step, engine.snapshot());
  });
  qtyRow.addEventListener("pointerdown", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    if (!(button instanceof HTMLButtonElement) || button.disabled) return;
    holdStep(button, () => engine.snapshot());
  });
  $("#qty-max").addEventListener("click", () => {
    const snapshot = engine.snapshot();
    const quote = snapshot.revealed.at(-1);
    orderQty = maxAffordableShares(
      snapshot.cash,
      snapshot.position,
      quotePrice(quote, "buy"),
      quotePrice(quote, "sell"),
      MAX_SHARES,
    );
    orderQty = Math.max(SHARE_STEP, Math.min(qtyCap(snapshot), orderQty));
    render(snapshot);
  });
  $("#qty-flatten").addEventListener("click", () => {
    const position = Math.abs(engine.snapshot().position);
    if (!position) return;
    orderQty = Math.max(SHARE_STEP, Math.min(MAX_SHARES, position));
    render(engine.snapshot());
  });
  speedBtn.addEventListener("click", () => {
    const next = engine.snapshot().playbackSpeed >= 4 ? 1 : 4;
    engine.setPlaybackSpeed(next);
  });
  flattenBtn.addEventListener("click", () => engine.flattenNow());
  decideBtn.addEventListener("click", () => engine.enterDecision());

  seeChatBtn.addEventListener("click", () => {
    decisionView = "chat";
    render(engine.snapshot());
  });

  thinkAgainBtn.addEventListener("click", () => {
    decisionView = "decide";
    render(engine.snapshot());
  });

  indicatorBar.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    if (!button) return;
    const overlay = button.getAttribute("data-overlay") as keyof OverlayFlags | null;
    if (overlay && overlay in overlayFlags) {
      overlayFlags[overlay] = !overlayFlags[overlay];
      render(engine.snapshot());
      return;
    }
    const key = button.getAttribute("data-indicator") as keyof IndicatorFlags | null;
    if (!key || !(key in indicatorFlags)) return;
    indicatorFlags[key] = !indicatorFlags[key];
    render(engine.snapshot());
  });

  $("#zoom-in").addEventListener("click", () => {
    chart?.scene.zoomBy(-4);
    renderIndicators(engine.snapshot());
    chartEl.dataset.levelLabels = (chart?.scene.chartLevelLabels() ?? [])
      .map((label) => label.text)
      .join("|");
  });
  $("#zoom-out").addEventListener("click", () => {
    chart?.scene.zoomBy(4);
    renderIndicators(engine.snapshot());
    chartEl.dataset.levelLabels = (chart?.scene.chartLevelLabels() ?? [])
      .map((label) => label.text)
      .join("|");
  });

  guessRow.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    const guess = button?.getAttribute("data-guess") as Guess | null;
    if (guess) engine.setGuess(guess);
  });

  actionRow.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest("button");
    const action = button?.getAttribute("data-action") as Action | null;
    if (action) engine.choose(action, orderQty);
  });

  engine.subscribe(render);
  window.addEventListener("resize", () => {
    chart?.scene.relayout();
  });
}

void boot();
