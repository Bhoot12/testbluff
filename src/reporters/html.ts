import type { AutopsyReport } from "../types.js";
import { generateSarif } from "./sarif.js";

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export interface HtmlReportOptions {
  /** When true, wires up live Studio SSE controls (re-run, live feed). */
  liveStudio?: boolean;
}

export function generateHtmlReport(
  report: AutopsyReport | null,
  options: HtmlReportOptions = {}
): string {
  const sarif = report ? generateSarif(report) : null;
  const embeddedReport = safeJsonForScript(report);
  const embeddedSarif = safeJsonForScript(sarif);
  const isLive = Boolean(options.liveStudio);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>TESTBLUFF — Test Honesty Autopsy Studio</title>
<style>
  :root {
    --bg: #090b0f;
    --surface: #11141c;
    --surface-2: #171b26;
    --surface-3: #1e2433;
    --border: #252c3d;
    --border-bright: #343e56;
    --text: #eef1f7;
    --text-muted: #93a0b8;
    --text-dim: #64708a;
    --crimson: #ff4757;
    --crimson-bg: rgba(255, 71, 87, 0.12);
    --crimson-border: rgba(255, 71, 87, 0.35);
    --emerald: #22c55e;
    --emerald-bg: rgba(34, 197, 94, 0.11);
    --emerald-border: rgba(34, 197, 94, 0.32);
    --amber: #f59e0b;
    --amber-bg: rgba(245, 158, 11, 0.12);
    --amber-border: rgba(245, 158, 11, 0.34);
    --cyan: #38bdf8;
    --cyan-bg: rgba(56, 189, 248, 0.12);
    --mono: ui-monospace, "JetBrains Mono", "Cascadia Code", "Fira Code", Menlo, Consolas, monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif;
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    font-size: 14px;
    line-height: 1.55;
    min-height: 100vh;
    -webkit-font-smoothing: antialiased;
  }

  /* Subtle engineering grid background */
  body {
    background-image:
      radial-gradient(circle at 12% 0%, rgba(255, 71, 87, 0.08), transparent 36%),
      radial-gradient(circle at 88% 4%, rgba(56, 189, 248, 0.07), transparent 34%),
      linear-gradient(rgba(255,255,255,0.018) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.018) 1px, transparent 1px);
    background-size: 100% 100%, 100% 100%, 32px 32px, 32px 32px;
  }

  .shell {
    max-width: 1380px;
    margin: 0 auto;
    padding: 24px 24px 64px;
  }

  /* Top Navigation Bar */
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 24px;
    flex-wrap: wrap;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand-mark {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: linear-gradient(135deg, #ff4757 0%, #c81e3a 100%);
    display: grid;
    place-items: center;
    font-family: var(--mono);
    font-weight: 800;
    font-size: 15px;
    color: #fff;
    box-shadow: 0 0 24px rgba(255, 71, 87, 0.35);
    letter-spacing: -0.05em;
  }
  .brand-title {
    font-family: var(--mono);
    font-weight: 700;
    font-size: 17px;
    letter-spacing: 0.08em;
  }
  .brand-sub {
    font-size: 12px;
    color: var(--text-muted);
    font-family: var(--mono);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .btn {
    background: var(--surface-2);
    color: var(--text);
    border: 1px solid var(--border-bright);
    padding: 7px 13px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
    font-family: var(--mono);
    cursor: pointer;
    transition: all 0.14s ease;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .btn:hover { background: var(--surface-3); border-color: var(--cyan); }
  .btn-primary {
    background: var(--crimson);
    border-color: var(--crimson);
    color: #fff;
  }
  .btn-primary:hover { background: #e83848; border-color: #ff6b78; }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }

  /* Verdict Hero Grid */
  .hero-grid {
    display: grid;
    grid-template-columns: 320px 1fr;
    gap: 18px;
    margin-bottom: 24px;
  }
  @media (max-width: 960px) {
    .hero-grid { grid-template-columns: 1fr; }
  }

  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 20px;
  }
  .gauge-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    position: relative;
  }
  .gauge-wrap {
    position: relative;
    width: 184px;
    height: 184px;
    margin: 4px auto 12px;
  }
  .gauge-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .gauge-value {
    font-family: var(--mono);
    font-size: 38px;
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 1;
  }
  .gauge-label {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-muted);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    margin-top: 6px;
  }

  .verdict-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.08em;
    padding: 5px 12px;
    border-radius: 999px;
    text-transform: uppercase;
  }
  .verdict-BLUFFING { background: var(--crimson-bg); color: var(--crimson); border: 1px solid var(--crimson-border); }
  .verdict-SUSPICIOUS { background: var(--amber-bg); color: var(--amber); border: 1px solid var(--amber-border); }
  .verdict-VERIFIED { background: var(--emerald-bg); color: var(--emerald); border: 1px solid var(--emerald-border); }

  .metrics-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 12px;
    margin-bottom: 16px;
  }
  @media (max-width: 720px) {
    .metrics-grid { grid-template-columns: repeat(2, 1fr); }
  }
  .stat-tile {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 15px;
  }
  .stat-k {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .stat-v {
    font-family: var(--mono);
    font-size: 26px;
    font-weight: 800;
    margin-top: 4px;
    letter-spacing: -0.03em;
  }
  .stat-sub {
    font-size: 11.5px;
    color: var(--text-dim);
    margin-top: 2px;
  }

  .meta-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    padding: 12px 14px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: 9px;
    font-family: var(--mono);
    font-size: 12px;
    color: var(--text-muted);
  }
  .meta-strip strong { color: var(--text); }

  /* Live Studio Banner */
  .live-bar {
    display: none;
    margin-bottom: 20px;
    padding: 14px 16px;
    border-radius: 10px;
    background: var(--surface);
    border: 1px solid var(--cyan);
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .live-bar.active { display: block; }
  .progress-track {
    height: 7px;
    background: var(--surface-3);
    border-radius: 999px;
    overflow: hidden;
    margin-top: 10px;
  }
  .progress-fill {
    height: 100%;
    width: 0%;
    background: linear-gradient(90deg, var(--cyan), var(--crimson));
    transition: width 0.2s ease;
  }

  /* Tabs */
  .tabs {
    display: flex;
    gap: 6px;
    margin-bottom: 18px;
    border-bottom: 1px solid var(--border);
    padding-bottom: 10px;
    flex-wrap: wrap;
  }
  .tab {
    background: transparent;
    border: 1px solid transparent;
    color: var(--text-muted);
    font-family: var(--mono);
    font-size: 12.5px;
    font-weight: 600;
    padding: 8px 14px;
    border-radius: 8px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    transition: all 0.12s ease;
  }
  .tab:hover { color: var(--text); background: var(--surface-2); }
  .tab.active {
    color: var(--text);
    background: var(--surface-2);
    border-color: var(--border-bright);
  }
  .badge {
    font-size: 11px;
    padding: 1px 7px;
    border-radius: 999px;
    font-family: var(--mono);
    font-weight: 700;
    white-space: nowrap;
  }
  .badge-red { background: var(--crimson-bg); color: var(--crimson); }
  .badge-amber { background: var(--amber-bg); color: var(--amber); }
  .badge-green { background: var(--emerald-bg); color: var(--emerald); }
  .badge-cyan { background: var(--cyan-bg); color: var(--cyan); }

  .panel { display: none; }
  .panel.active { display: block; }

  /* Filter Toolbar */
  .toolbar {
    display: flex;
    gap: 10px;
    margin-bottom: 14px;
    flex-wrap: wrap;
    align-items: center;
  }
  .input, .select {
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border-bright);
    border-radius: 7px;
    padding: 7px 11px;
    font-family: var(--mono);
    font-size: 12px;
    outline: none;
  }
  .input:focus, .select:focus { border-color: var(--cyan); }
  .input { min-width: 240px; flex: 1; max-width: 420px; }

  /* Survivor Cards */
  .survivor-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .survivor-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-left: 3px solid var(--crimson);
    border-radius: 10px;
    overflow: hidden;
  }
  .survivor-card.sev-high { border-left-color: var(--amber); }
  .survivor-card.sev-medium { border-left-color: var(--cyan); }
  .survivor-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 13px 16px;
    cursor: pointer;
    flex-wrap: wrap;
  }
  .survivor-head:hover { background: rgba(255,255,255,0.02); }
  .survivor-meta {
    display: flex;
    align-items: center;
    gap: 9px;
    flex-wrap: wrap;
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .sev-tag {
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.08em;
    padding: 2px 7px;
    border-radius: 4px;
    text-transform: uppercase;
  }
  .sev-tag.critical { background: var(--crimson); color: #fff; }
  .sev-tag.high { background: var(--amber-bg); color: var(--amber); border: 1px solid var(--amber-border); }
  .sev-tag.medium { background: var(--cyan-bg); color: var(--cyan); }
  .sev-tag.low { background: var(--surface-3); color: var(--text-muted); }

  .diff-box {
    margin: 0 16px 14px;
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .diff-line {
    padding: 6px 12px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .diff-old { background: rgba(255, 71, 87, 0.11); color: #ff8e98; }
  .diff-new { background: rgba(34, 197, 94, 0.10); color: #7ef2a6; }

  .survivor-body {
    padding: 0 16px 16px;
    border-top: 1px solid var(--border);
    background: var(--surface-2);
  }
  .why-box {
    padding: 12px 0;
    color: var(--text-muted);
    font-size: 13px;
  }
  .kill-test-wrap {
    position: relative;
    background: #07090d;
    border: 1px solid var(--border-bright);
    border-radius: 8px;
    padding: 12px 14px;
    font-family: var(--mono);
    font-size: 12px;
    overflow-x: auto;
    color: #d7e3f7;
  }
  .kill-test-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 8px;
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--text-muted);
  }

  /* File Heatmap & Source Autopsy */
  .autopsy-split {
    display: grid;
    grid-template-columns: 330px 1fr;
    gap: 16px;
    align-items: start;
  }
  @media (max-width: 960px) {
    .autopsy-split { grid-template-columns: 1fr; }
  }
  .file-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .file-item {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 9px;
    padding: 12px 14px;
    cursor: pointer;
    transition: all 0.12s ease;
  }
  .file-item:hover, .file-item.active {
    border-color: var(--cyan);
    background: var(--surface-2);
  }
  .file-item-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-size: 12.5px;
    margin-bottom: 7px;
  }
  .file-bar {
    height: 6px;
    border-radius: 999px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .file-bar-fill { height: 100%; }

  .code-viewer {
    background: #080a0e;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
  }
  .code-viewer-head {
    padding: 11px 15px;
    background: var(--surface-2);
    border-bottom: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .code-lines {
    max-height: 640px;
    overflow: auto;
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.65;
  }
  .code-row {
    display: grid;
    grid-template-columns: 50px 26px minmax(0, 1fr);
    padding: 0 12px 0 0;
    border-bottom: 1px solid rgba(255,255,255,0.02);
  }
  .code-row.has-survivor {
    background: rgba(255, 71, 87, 0.13);
    cursor: pointer;
  }
  .code-row.has-survivor:hover { background: rgba(255, 71, 87, 0.21); }
  .code-row.all-killed {
    background: rgba(34, 197, 94, 0.06);
  }
  .ln {
    text-align: right;
    padding-right: 10px;
    color: var(--text-dim);
    user-select: none;
  }
  .gutter-dot {
    text-align: center;
    font-weight: 800;
  }
  .code-text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .inline-mutants {
    background: var(--surface-2);
    border-top: 1px solid var(--crimson-border);
    border-bottom: 1px solid var(--crimson-border);
    padding: 12px 16px;
  }

  /* Theater cards */
  .theater-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-left: 3px solid var(--amber);
    border-radius: 10px;
    padding: 14px 16px;
    margin-bottom: 10px;
  }
  .theater-card.sev-critical { border-left-color: var(--crimson); }
  .theater-snippet {
    margin: 8px 0;
    padding: 8px 11px;
    background: #07090d;
    border: 1px solid var(--border);
    border-radius: 6px;
    font-family: var(--mono);
    font-size: 12px;
    color: #fca5a5;
    overflow-x: auto;
  }

  .empty-state {
    text-align: center;
    padding: 48px 20px;
    color: var(--text-muted);
    background: var(--surface);
    border: 1px dashed var(--border-bright);
    border-radius: 12px;
    font-family: var(--mono);
  }

  .c-red { color: var(--crimson); }
  .c-green { color: var(--emerald); }
  .c-amber { color: var(--amber); }
  .c-cyan { color: var(--cyan); }
</style>
</head>
<body>
<div class="shell">
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark">TB</div>
      <div>
        <div class="brand-title">TESTBLUFF <span style="color:var(--text-dim);font-weight:400;font-size:12px;">AUTOPSY STUDIO</span></div>
        <div class="brand-sub" id="subtitle">Your tests are green. Call their bluff.</div>
      </div>
    </div>
    <div class="actions">
      ${isLive ? `<button class="btn btn-primary" id="btnRerun">▶ Run Live Autopsy</button>` : ""}
      <button class="btn" id="btnExportJson">↓ Export JSON</button>
      <button class="btn" id="btnExportSarif">↓ Export SARIF 2.1</button>
    </div>
  </header>

  <div class="live-bar" id="liveBar">
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;">
      <span id="liveStatus">Initializing shadow sandboxes...</span>
      <span id="liveCounter" style="color:var(--cyan);">0 / 0</span>
    </div>
    <div class="progress-track"><div class="progress-fill" id="liveFill"></div></div>
  </div>

  <section class="hero-grid" id="heroSection">
    <div class="card gauge-card">
      <div class="gauge-wrap">
        <svg viewBox="0 0 180 180" width="184" height="184">
          <circle cx="90" cy="90" r="76" fill="none" stroke="#1e2433" stroke-width="14" />
          <circle id="gaugeArc" cx="90" cy="90" r="76" fill="none" stroke="#ff4757" stroke-width="14"
            stroke-linecap="round" stroke-dasharray="477.52" stroke-dashoffset="477.52"
            transform="rotate(-90 90 90)" style="transition: stroke-dashoffset 0.7s ease, stroke 0.3s ease;" />
        </svg>
        <div class="gauge-center">
          <div class="gauge-value" id="honestyVal">--%</div>
          <div class="gauge-label">Honesty Score</div>
        </div>
      </div>
      <div id="verdictPill" class="verdict-pill verdict-SUSPICIOUS">READY</div>
      <div id="penaltyNote" style="margin-top:8px;font-family:var(--mono);font-size:11.5px;color:var(--text-dim);"></div>
    </div>

    <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;">
      <div>
        <div class="metrics-grid">
          <div class="stat-tile">
            <div class="stat-k">Surviving Bugs</div>
            <div class="stat-v c-red" id="statSurvived">0</div>
            <div class="stat-sub" id="statSurvivedSub">passed green tests</div>
          </div>
          <div class="stat-tile">
            <div class="stat-k">Mutants Killed</div>
            <div class="stat-v c-green" id="statKilled">0</div>
            <div class="stat-sub" id="statTotalSub">of 0 injected</div>
          </div>
          <div class="stat-tile">
            <div class="stat-k">Security Proof</div>
            <div class="stat-v c-cyan" id="statSecurity">N/A</div>
            <div class="stat-sub" id="statSecuritySub">guard mutations</div>
          </div>
          <div class="stat-tile">
            <div class="stat-k">Test Theater</div>
            <div class="stat-v c-amber" id="statTheater">0</div>
            <div class="stat-sub" id="statTheaterSub">fake-green patterns</div>
          </div>
        </div>
      </div>
      <div class="meta-strip" id="metaStrip">
        <span>Mode: <strong id="metaMode">-</strong></span>
        <span>Runner: <strong id="metaRunner">-</strong></span>
        <span>Baseline: <strong id="metaBaseline">-</strong></span>
        <span>Duration: <strong id="metaDuration">-</strong></span>
        <span>Files: <strong id="metaFiles">-</strong></span>
      </div>
    </div>
  </section>

  <nav class="tabs">
    <button class="tab active" data-tab="survivors">Surviving Bugs <span class="badge badge-red" id="tabSurvCount">0</span></button>
    <button class="tab" data-tab="autopsy">Code Autopsy <span class="badge badge-cyan" id="tabFileCount">0</span></button>
    <button class="tab" data-tab="theater">AI Test Theater <span class="badge badge-amber" id="tabTheaterCount">0</span></button>
  </nav>

  <section class="panel active" id="panel-survivors">
    <div class="toolbar">
      <input class="input" id="searchInput" type="search" placeholder="Filter by file, symbol, operator, or code..." />
      <select class="select" id="sevFilter">
        <option value="all">All Severities</option>
        <option value="critical">Critical Only</option>
        <option value="high">High Only</option>
        <option value="medium">Medium Only</option>
      </select>
      <select class="select" id="catFilter">
        <option value="all">All Categories</option>
        <option value="security">Security Guards</option>
        <option value="boundary">Boundaries</option>
        <option value="logic">Logic</option>
        <option value="return">Returns</option>
        <option value="async">Async</option>
        <option value="arithmetic">Arithmetic</option>
      </select>
    </div>
    <div class="survivor-list" id="survivorList"></div>
  </section>

  <section class="panel" id="panel-autopsy">
    <div class="autopsy-split">
      <div class="file-list" id="fileList"></div>
      <div class="code-viewer" id="codeViewer">
        <div class="empty-state">Select a file to inspect line-by-line surviving mutants.</div>
      </div>
    </div>
  </section>

  <section class="panel" id="panel-theater">
    <div id="theaterList"></div>
  </section>
</div>

<script>
const IS_LIVE_STUDIO = ${isLive ? "true" : "false"};
let REPORT = ${embeddedReport};
let SARIF = ${embeddedSarif};
let activeFile = null;
let expandedLine = null;

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function scoreColor(score) {
  if (score >= 85) return "#22c55e";
  if (score >= 65) return "#f59e0b";
  return "#ff4757";
}

function downloadFile(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function renderAll() {
  if (!REPORT) return;
  const s = REPORT.summary;

  document.getElementById("subtitle").textContent =
    REPORT.rootDir + "  ·  generated " + new Date(REPORT.generatedAt).toLocaleString();

  // Gauge
  const circ = 2 * Math.PI * 76;
  const offset = circ * (1 - Math.max(0, Math.min(100, s.honestyScore)) / 100);
  const arc = document.getElementById("gaugeArc");
  const col = scoreColor(s.honestyScore);
  arc.style.stroke = col;
  arc.style.strokeDashoffset = String(offset);

  const valEl = document.getElementById("honestyVal");
  valEl.textContent = s.honestyScore.toFixed(1) + "%";
  valEl.style.color = col;

  const pill = document.getElementById("verdictPill");
  pill.className = "verdict-pill verdict-" + s.verdict;
  pill.textContent = s.verdict === "BLUFFING" ? "BLUFF EXPOSED" : s.verdict === "VERIFIED" ? "VERIFIED HONEST" : "SUSPICIOUS";

  document.getElementById("penaltyNote").textContent =
    s.theaterPenalty > 0 ? "Includes -" + s.theaterPenalty + "% test-theater penalty" : "Zero test-theater penalty";

  // Stats
  document.getElementById("statSurvived").textContent = String(s.survived);
  document.getElementById("statSurvived").className = "stat-v " + (s.survived > 0 ? "c-red" : "c-green");
  document.getElementById("statKilled").textContent = String(s.killed + s.timeout);
  document.getElementById("statTotalSub").textContent = "of " + s.totalMutants + " injected";
  document.getElementById("statSecurity").textContent = s.securityScore === null ? "N/A" : s.securityScore.toFixed(0) + "%";
  document.getElementById("statSecurity").className =
    "stat-v " + (s.securityScore === null ? "c-cyan" : s.securityScore >= 90 ? "c-green" : "c-red");
  document.getElementById("statSecuritySub").textContent =
    s.securityTotal > 0 ? s.securityKilled + "/" + s.securityTotal + " guards caught" : "no guards in scope";
  document.getElementById("statTheater").textContent = String(s.theaterCount);
  document.getElementById("statTheaterSub").textContent =
    s.theaterCritical + " critical · " + s.theaterHigh + " high";

  document.getElementById("metaMode").textContent = REPORT.mode.toUpperCase();
  document.getElementById("metaRunner").textContent = REPORT.runner ? REPORT.runner.command : "static-only";
  document.getElementById("metaBaseline").textContent = s.baselineDurationMs + "ms";
  document.getElementById("metaDuration").textContent = (s.totalDurationMs / 1000).toFixed(2) + "s";
  document.getElementById("metaFiles").textContent = s.filesAnalyzed + " src / " + s.testFilesAudited + " test";

  document.getElementById("tabSurvCount").textContent = String(REPORT.survivors.length);
  document.getElementById("tabFileCount").textContent = String(REPORT.files.length);
  document.getElementById("tabTheaterCount").textContent = String(REPORT.theaterFindings.length);

  renderSurvivors();
  renderFileList();
  renderTheater();
}

function renderSurvivors() {
  const container = document.getElementById("survivorList");
  const q = (document.getElementById("searchInput").value || "").toLowerCase();
  const sev = document.getElementById("sevFilter").value;
  const cat = document.getElementById("catFilter").value;

  const list = (REPORT.survivors || []).filter((r) => {
    const m = r.mutant;
    if (sev !== "all" && m.severity !== sev) return false;
    if (cat !== "all" && m.category !== cat) return false;
    if (q) {
      const hay = (m.id + " " + m.file + " " + m.enclosingSymbol + " " + m.operator + " " + m.originalLine + " " + m.mutatedLine + " " + m.description).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (list.length === 0) {
    container.innerHTML = '<div class="empty-state">No surviving mutants match the current filter.</div>';
    return;
  }

  container.innerHTML = list.map((r, idx) => {
    const m = r.mutant;
    const sug = r.suggestion;
    return '<article class="survivor-card sev-' + esc(m.severity) + '">' +
      '<div class="survivor-head" data-toggle="' + idx + '">' +
        '<div class="survivor-meta">' +
          '<span class="sev-tag ' + esc(m.severity) + '">' + esc(m.severity) + '</span>' +
          '<strong>' + esc(m.id) + '</strong>' +
          '<span class="c-cyan">' + esc(m.file) + ':' + m.line + '</span>' +
          '<span style="color:var(--text-dim);">in ' + esc(m.enclosingSymbol) + '</span>' +
          '<span class="badge badge-cyan">' + esc(m.operator) + '</span>' +
        '</div>' +
        '<span style="font-family:var(--mono);font-size:11.5px;color:var(--text-muted);">' + r.durationMs + 'ms · ALL TESTS PASSED</span>' +
      '</div>' +
      '<div class="diff-box">' +
        '<div class="diff-line diff-old">- ' + esc(m.originalLine.trim()) + '</div>' +
        '<div class="diff-line diff-new">+ ' + esc(m.mutatedLine.trim()) + '</div>' +
      '</div>' +
      '<div class="survivor-body">' +
        '<div class="why-box"><strong style="color:var(--text);">Why it survived:</strong> ' + esc(sug ? sug.explanation : m.description) + '</div>' +
        (sug ? '<div class="kill-test-head"><span>Suggested Kill Test → <strong>' + esc(sug.targetTestFile) + '</strong></span>' +
          '<button class="btn" data-copy-idx="' + idx + '">Copy Test</button></div>' +
          '<pre class="kill-test-wrap"><code>' + esc(sug.code) + '</code></pre>' : '') +
      '</div>' +
    '</article>';
  }).join("");

  container.querySelectorAll("[data-copy-idx]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const i = Number(btn.getAttribute("data-copy-idx"));
      const code = list[i] && list[i].suggestion ? list[i].suggestion.code : "";
      if (navigator.clipboard && code) {
        navigator.clipboard.writeText(code);
        btn.textContent = "Copied!";
        setTimeout(() => { btn.textContent = "Copy Test"; }, 1400);
      }
    });
  });
}

function renderFileList() {
  const listEl = document.getElementById("fileList");
  const files = REPORT.files || [];
  if (files.length === 0) {
    listEl.innerHTML = '<div class="empty-state">No source files were mutated in this run.</div>';
    return;
  }
  if (!activeFile || !files.some((f) => f.file === activeFile)) {
    activeFile = files[0].file;
    expandedLine = null;
  }

  listEl.innerHTML = files.map((f) => {
    const col = scoreColor(f.honestyScore);
    const active = f.file === activeFile ? " active" : "";
    return '<div class="file-item' + active + '" data-file="' + esc(f.file) + '">' +
      '<div class="file-item-top">' +
        '<strong style="word-break:break-all;">' + esc(f.file) + '</strong>' +
        '<span style="color:' + col + ';font-weight:800;">' + f.honestyScore.toFixed(1) + '%</span>' +
      '</div>' +
      '<div class="file-bar"><div class="file-bar-fill" style="width:' + f.honestyScore + '%;background:' + col + ';"></div></div>' +
      '<div style="display:flex;justify-content:space-between;margin-top:6px;font-family:var(--mono);font-size:11px;color:var(--text-dim);">' +
        '<span>' + f.killed + ' killed · <strong class="' + (f.survived > 0 ? "c-red" : "c-green") + '">' + f.survived + ' survived</strong></span>' +
        '<span>' + (f.securityScore !== null ? 'sec ' + f.securityScore.toFixed(0) + '%' : f.language) + '</span>' +
      '</div>' +
    '</div>';
  }).join("");

  listEl.querySelectorAll("[data-file]").forEach((el) => {
    el.addEventListener("click", () => {
      activeFile = el.getAttribute("data-file");
      expandedLine = null;
      renderFileList();
    });
  });

  renderCodeViewer();
}

function renderCodeViewer() {
  const viewer = document.getElementById("codeViewer");
  const fa = (REPORT.files || []).find((f) => f.file === activeFile);
  if (!fa) {
    viewer.innerHTML = '<div class="empty-state">Select a file to inspect.</div>';
    return;
  }

  const byLine = new Map();
  for (const r of fa.results) {
    const arr = byLine.get(r.mutant.line) || [];
    arr.push(r);
    byLine.set(r.mutant.line, arr);
  }

  const rowsHtml = fa.sourceLines.map((lineText, idx) => {
    const ln = idx + 1;
    const hits = byLine.get(ln) || [];
    const survs = hits.filter((h) => h.status === "survived");
    const cls = survs.length > 0 ? " has-survivor" : hits.length > 0 ? " all-killed" : "";
    const dot = survs.length > 0 ? '<span class="c-red">●</span>' : hits.length > 0 ? '<span class="c-green">✓</span>' : "";
    let html = '<div class="code-row' + cls + '" data-ln="' + ln + '">' +
      '<span class="ln">' + ln + '</span>' +
      '<span class="gutter-dot">' + dot + '</span>' +
      '<span class="code-text">' + esc(lineText || " ") + '</span>' +
    '</div>';

    if (expandedLine === ln && hits.length > 0) {
      html += '<div class="inline-mutants">' + hits.map((h) => {
        const badge = h.status === "survived"
          ? '<span class="badge badge-red">SURVIVED</span>'
          : '<span class="badge badge-green">' + esc(h.status.toUpperCase()) + '</span>';
        return '<div style="margin-bottom:8px;">' +
          '<div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;">' + badge +
          '<strong>' + esc(h.mutant.id) + '</strong> <span style="color:var(--text-muted);">' + esc(h.mutant.description) + '</span></div>' +
          '<div class="diff-box" style="margin:0;">' +
            '<div class="diff-line diff-old">- ' + esc(h.mutant.originalLine.trim()) + '</div>' +
            '<div class="diff-line diff-new">+ ' + esc(h.mutant.mutatedLine.trim()) + '</div>' +
          '</div></div>';
      }).join("") + '</div>';
    }
    return html;
  }).join("");

  viewer.innerHTML =
    '<div class="code-viewer-head">' +
      '<strong>' + esc(fa.file) + '</strong>' +
      '<span style="color:var(--text-muted);">Click crimson lines to inspect surviving mutants</span>' +
    '</div>' +
    '<div class="code-lines">' + rowsHtml + '</div>';

  viewer.querySelectorAll(".code-row.has-survivor, .code-row.all-killed").forEach((row) => {
    row.addEventListener("click", () => {
      const ln = Number(row.getAttribute("data-ln"));
      expandedLine = expandedLine === ln ? null : ln;
      renderCodeViewer();
    });
  });
}

function renderTheater() {
  const el = document.getElementById("theaterList");
  const list = REPORT.theaterFindings || [];
  if (list.length === 0) {
    el.innerHTML = '<div class="empty-state">Zero AI test-theater or diff-sabotage patterns detected.</div>';
    return;
  }
  el.innerHTML = list.map((f) => {
    return '<div class="theater-card sev-' + esc(f.severity) + '">' +
      '<div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap;font-family:var(--mono);font-size:12.5px;">' +
        '<span class="sev-tag ' + esc(f.severity) + '">' + esc(f.severity) + '</span>' +
        '<strong>' + esc(f.ruleId) + ' · ' + esc(f.ruleName) + '</strong>' +
        '<span class="c-cyan">' + esc(f.file) + ':' + f.line + '</span>' +
      '</div>' +
      '<div style="margin-top:6px;color:var(--text);">' + esc(f.message) + '</div>' +
      '<pre class="theater-snippet">' + esc(f.snippet) + '</pre>' +
      '<div style="font-size:12.5px;color:var(--text-muted);"><strong style="color:var(--emerald);">Remediation:</strong> ' + esc(f.remediation) + '</div>' +
    '</div>';
  }).join("");
}

// Tabs
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById("panel-" + tab.getAttribute("data-tab")).classList.add("active");
  });
});

// Filters
["searchInput", "sevFilter", "catFilter"].forEach((id) => {
  document.getElementById(id).addEventListener("input", renderSurvivors);
});

// Exports
document.getElementById("btnExportJson").addEventListener("click", () => {
  if (!REPORT) return;
  downloadFile("testbluff-report.json", JSON.stringify(REPORT, null, 2), "application/json");
});
document.getElementById("btnExportSarif").addEventListener("click", () => {
  if (IS_LIVE_STUDIO) {
    window.location.href = "/api/sarif";
    return;
  }
  if (!SARIF) return;
  downloadFile("testbluff.sarif", JSON.stringify(SARIF, null, 2), "application/sarif+json");
});

// Live Studio SSE integration
if (IS_LIVE_STUDIO) {
  const btn = document.getElementById("btnRerun");
  const liveBar = document.getElementById("liveBar");
  const liveStatus = document.getElementById("liveStatus");
  const liveCounter = document.getElementById("liveCounter");
  const liveFill = document.getElementById("liveFill");

  const es = new EventSource("/api/events");
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "stage") {
        liveBar.classList.add("active");
        liveStatus.textContent = msg.message;
      } else if (msg.type === "mutants_generated") {
        liveBar.classList.add("active");
        liveCounter.textContent = "0 / " + msg.total;
        liveStatus.textContent = "Generated " + msg.total + " mutants (" + msg.securityCount + " security guards) across " + msg.files + " files";
      } else if (msg.type === "mutant_done") {
        liveBar.classList.add("active");
        const pct = msg.total > 0 ? Math.round((msg.index / msg.total) * 100) : 100;
        liveFill.style.width = pct + "%";
        liveCounter.textContent = msg.index + " / " + msg.total;
        liveStatus.textContent =
          (msg.result.status === "survived" ? "BLUFF: " : "KILLED: ") +
          msg.result.mutant.id + " (" + msg.result.mutant.file + ":" + msg.result.mutant.line + ")";
      } else if (msg.type === "complete") {
        REPORT = msg.report;
        liveFill.style.width = "100%";
        liveStatus.textContent = "Autopsy complete — Honesty Score " + msg.report.summary.honestyScore.toFixed(1) + "%";
        if (btn) btn.disabled = false;
        renderAll();
      } else if (msg.type === "error") {
        liveBar.classList.add("active");
        liveStatus.textContent = "Error: " + msg.message;
        if (btn) btn.disabled = false;
      }
    } catch {}
  };

  if (btn) {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      liveBar.classList.add("active");
      liveFill.style.width = "0%";
      liveStatus.textContent = "Starting live autopsy...";
      await fetch("/api/run", { method: "POST" });
    });
  }
}

renderAll();
</script>
</body>
</html>`;
}
