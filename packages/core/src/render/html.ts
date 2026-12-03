// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/**
 * Self-contained HTML report. No scripts, no external resources; a Content-Security-Policy forbids both. Every
 * string from the model is escaped. Each flow is drawn as a blueprint: what exists in solid lines, what the
 * scenarios show is missing as dashed "ghost" shapes.
 */
import { handoffCovered, handoffsOf } from '../detectors/index.js';
import { acceptedCount, categoryLabel, CATEGORY_SHORT, severityCountLabel, severityLabel, ui, verdictCount, verdictLabel } from '../i18n.js';
import { CATEGORIES } from '../types.js';
import type { Flow, Gap, Handler, Report, Scenario, ScenarioVerdict, Step, SystemModel } from '../types.js';
import { VERSION } from '../version.js';
import { esc, firstLocation, pct } from './common.js';

const W = 164;
const H = 84;
const GAP = 38;
const BRANCH_H = 42;
const BRANCH_GAP = 10;
const LANE = 22;
const VERDICT_RANK: Record<ScenarioVerdict, number> = { unhandled: 0, unbounded: 1, inconsistent: 2, stuck: 3, handled: 4 };

function trunc(text: string, n: number): string {
  return text.length > n ? `${text.slice(0, n - 1)}…` : text;
}

/** Splits a label into at most `lines` lines of `n` characters. */
function lines(text: string, n: number, max: number): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    if (line && (line + ' ' + w).length > n) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  if (out.length > max) {
    const kept = out.slice(0, max);
    kept[max - 1] = trunc(`${kept[max - 1]} ${out.slice(max).join(' ')}`, n);
    return kept;
  }
  return out.map((l) => trunc(l, n));
}

function handlerText(h: Handler | undefined): string {
  if (!h) return '?';
  let text: string = h.action;
  if (h.action === 'goto' && h.target) text += ` ${h.target}`;
  if (h.max !== undefined) text += ` ×${h.max}`;
  if (h.then) text += ` → ${handlerText(h.then)}`;
  return text;
}

function lastOf(s: Scenario): Scenario['path'][number] {
  return s.path[s.path.length - 1] as Scenario['path'][number];
}

function outcomeStatus(report: Report, flow: Flow, step: Step, outcome: string): { verdict: ScenarioVerdict; scenario?: Scenario } {
  let best: Scenario | undefined;
  for (const s of report.scenarios) {
    if (s.flow !== flow.id) continue;
    const last = lastOf(s);
    if (last.step !== step.id || last.outcome !== outcome) continue;
    if (!best || VERDICT_RANK[s.verdict] < VERDICT_RANK[best.verdict]) best = s;
  }
  return best ? { verdict: best.verdict, scenario: best } : { verdict: 'handled' };
}

function flowDiagram(report: Report, model: SystemModel, flow: Flow): string {
  const lang = report.lang;
  const comp = (id: string | undefined): string => (id ? model.components.find((c) => c.id === id)?.name ?? id : '');
  const index = new Map(flow.steps.map((s, i) => [s.id, i]));
  // Unverified hand-offs, shortest span first so that lanes nest without crossing labels.
  const arcs = handoffsOf(model)
    .filter((h) => h.flow === flow.id && !handoffCovered(model, h))
    .map((h) => ({ h, a: index.get(h.from.step.id) ?? 0, b: index.get(h.to.step.id) ?? 0 }))
    .sort((p, q) => p.b - p.a - (q.b - q.a) || p.a - q.a);
  const top = 26 + arcs.length * LANE;
  const maxBranches = Math.max(0, ...flow.steps.map((s) => s.outcomes.length - 1));
  const width = 24 + flow.steps.length * (W + GAP) + 40;
  const height = top + H + (maxBranches > 0 ? 22 + maxBranches * (BRANCH_H + BRANCH_GAP) : 0) + 18;
  const parts: string[] = [];
  const x = (i: number): number => 24 + i * (W + GAP);

  // Each hand-off gets its own lane: up from the first effect, across, down onto the second.
  arcs.forEach(({ h, a, b }, k) => {
    const ax = x(a) + W / 2 + 8;
    const bx = x(b) + W / 2 - 8;
    const lane = top - 14 - k * LANE;
    parts.push(`<path class="arc" d="M${ax},${top} V${lane} H${bx} V${top - 3}" marker-end="url(#arrow-miss)"/>`);
    parts.push(`<text class="arc-label" x="${ax + 6}" y="${lane - 4}">${esc(ui(lang, 'unverified'))}: ${esc(trunc(`${h.from.effect.label} ⇒ ${h.to.effect.label}`, Math.max(24, Math.floor((bx - ax) / 6))))}</text>`);
  });

  flow.steps.forEach((step, i) => {
    const bx = x(i);
    // Happy-path arrow to the next step (or the end marker).
    const nextX = i + 1 < flow.steps.length ? x(i + 1) : x(i) + W + GAP - 14;
    parts.push(`<line class="happy" x1="${bx + W}" y1="${top + H / 2}" x2="${nextX - 4}" y2="${top + H / 2}" marker-end="url(#arrow)"/>`);
    const external = model.components.find((c) => c.id === step.component)?.kind === 'external';
    parts.push(`<rect class="box${external ? ' external' : ''}" x="${bx}" y="${top}" width="${W}" height="${H}" rx="10"/>`);
    let ty = top + 22;
    for (const l of lines(step.action, 20, 2)) {
      parts.push(`<text class="step" x="${bx + 12}" y="${ty}">${esc(l)}</text>`);
      ty += 16;
    }
    if (step.component) parts.push(`<text class="comp" x="${bx + 12}" y="${top + H - 26}">${esc(trunc(`${comp(step.component)} · ${step.kind}`, 24))}</text>`);
    if (step.effect) parts.push(`<text class="effect" x="${bx + 12}" y="${top + H - 10}">✦ ${esc(trunc(step.effect.label + (step.effect.undo ? ` ↺ ${step.effect.undo}` : ''), 24))}</text>`);

    const branches = step.outcomes.slice(1);
    const spine = bx + 14;
    if (branches.length > 0) {
      const lastY = top + H + 22 + (branches.length - 1) * (BRANCH_H + BRANCH_GAP) + BRANCH_H / 2;
      parts.push(`<line class="drop" x1="${spine}" y1="${top + H}" x2="${spine}" y2="${lastY}"/>`);
    }
    branches.forEach((outcome, k) => {
      const handler = step.on[outcome] ?? step.on['otherwise'];
      const status = outcomeStatus(report, flow, step, outcome);
      const y = top + H + 22 + k * (BRANCH_H + BRANCH_GAP);
      const missing = status.verdict !== 'handled' || !handler;
      const cls = !handler || status.verdict === 'unhandled' || status.verdict === 'unbounded' ? 'ghost' : status.verdict === 'inconsistent' ? 'ghost inconsistent' : status.verdict === 'stuck' ? 'ghost stuck' : 'branch';
      parts.push(`<line class="${missing ? 'drop missing' : 'drop'}" x1="${spine}" y1="${y + BRANCH_H / 2}" x2="${bx + 26}" y2="${y + BRANCH_H / 2}"/>`);
      parts.push(`<rect class="${cls}" x="${bx + 26}" y="${y}" width="${W - 26}" height="${BRANCH_H}" rx="8"/>`);
      parts.push(`<text class="outcome" x="${bx + 34}" y="${y + 17}">${esc(trunc(`✗ ${outcome} → ${handlerText(handler)}`, 20))}</text>`);
      let detail = '';
      if (!handler || status.verdict === 'unhandled') detail = `? ${ui(lang, 'noAnswer')}`;
      else if (status.verdict === 'unbounded') detail = lang === 'es' ? '∞ sin límite' : '∞ no limit';
      else if (status.verdict === 'inconsistent' && status.scenario) detail = `${status.scenario.dangling.join(', ')} · ${ui(lang, 'dangling')}`;
      else if (status.verdict === 'stuck' && status.scenario) detail = lang === 'es' ? `queda en «${status.scenario.endState}»` : `stuck in “${status.scenario.endState}”`;
      else if (handler?.set) detail = `→ ${handler.set}`;
      if (detail) parts.push(`<text class="${missing ? 'miss-text' : 'detail'}" x="${bx + 34}" y="${y + 33}">${esc(trunc(detail, 21))}</text>`);
    });
  });
  const endX = x(flow.steps.length - 1) + W + GAP - 4;
  parts.push(`<circle class="end" cx="${endX}" cy="${top + H / 2}" r="9"/>`);
  return `<svg class="flow" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(flow.name)}">
<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrowhead"/></marker>
<marker id="arrow-miss" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="arrowhead-miss"/></marker></defs>
${parts.join('\n')}
</svg>`;
}

function chipPath(s: Scenario): string {
  return s.path.map((p) => `<span class="chip ${p.happy ? 'ok' : 'ko'}">${esc(p.label)} ${p.happy ? '✓' : `✗ ${esc(p.outcome)}`}</span>`).join('<span class="sep">→</span>');
}

function gapCard(report: Report, gap: Gap): string {
  const lang = report.lang;
  return `<article class="gap sev-${gap.severity}${gap.accepted ? ' is-accepted' : ''}" id="${esc(gap.id)}">
  <header>
    <span class="pill sev-${gap.severity}">${esc(severityLabel(lang, gap.severity))}</span>
    <span class="cat">${esc(CATEGORY_SHORT[gap.category][lang])}</span>
    ${gap.inferred ? `<span class="tag">${esc(ui(lang, 'inferred'))}</span>` : ''}
    ${gap.accepted ? `<span class="tag ok">${esc(ui(lang, 'acceptedOne'))}</span>` : ''}
  </header>
  <h3>${esc(gap.title)}</h3>
  <p class="meta">${esc(gap.subject)} · <code>${esc(firstLocation(report, gap))}</code></p>
  ${gap.accepted ? `<p class="accepted"><strong>${esc(ui(lang, 'acceptedBecause'))}:</strong> ${esc(gap.accepted.reason)}${gap.accepted.by ? ` — ${esc(gap.accepted.by)}` : ''}</p>` : ''}
  ${gap.scenario ? `<div class="path"><span class="label">${esc(ui(lang, 'scenario'))}</span>${chipPath(gap.scenario)}</div>` : ''}
  <p><span class="label">${esc(ui(lang, 'why'))}</span>${esc(gap.explanation)}</p>
  <p class="build"><span class="label">${esc(ui(lang, 'build'))}</span>${esc(gap.suggestion)}</p>
  ${gap.evidence.length ? `<ul class="evidence">${gap.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
  ${gap.snippet ? `<details><summary>${esc(ui(lang, 'fix'))}</summary><pre>${esc(gap.snippet)}</pre></details>` : ''}
  <p class="gid">${esc(ui(lang, 'id'))}: <code>${esc(gap.id)}</code></p>
</article>`;
}

const CSS = `
:root{--paper:#f5f3ec;--grid:rgba(29,36,51,.055);--ink:#1d2433;--muted:#5b6475;--panel:#fffdf8;--line:#cfd3da;--accent:#1f5fbf;
--miss:#e03e1a;--miss-fill:rgba(224,62,26,.07);--incons:#b3125a;--incons-fill:rgba(179,18,90,.07);--stuck:#b7791f;--stuck-fill:rgba(183,121,31,.08);
--critical:#b3125a;--high:#e03e1a;--medium:#b7791f;--low:#6b7280;--ok:#1d7a4f;
--serif:"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;--sans:"Segoe UI",system-ui,-apple-system,Roboto,"Helvetica Neue",Arial,sans-serif;--mono:ui-monospace,"Cascadia Code","SF Mono",Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--paper:#0e1220;--grid:rgba(230,232,239,.045);--ink:#e6e8ef;--muted:#9aa3b5;--panel:#151a2b;--line:#2c3550;--accent:#7aa7ff;
--miss:#ff6a45;--miss-fill:rgba(255,106,69,.09);--incons:#ff5fa8;--incons-fill:rgba(255,95,168,.09);--stuck:#f0b44c;--stuck-fill:rgba(240,180,76,.09);
--critical:#ff5fa8;--high:#ff6a45;--medium:#f0b44c;--low:#9aa3b5;--ok:#4cc38a}}
*{box-sizing:border-box}
html{background:var(--paper);background-image:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:24px 24px}
body{margin:0;color:var(--ink);font:15px/1.55 var(--sans)}
main{max-width:1180px;margin:0 auto;padding:48px 28px 80px}
h1,h2,h3{font-family:var(--serif);font-weight:600;letter-spacing:-.01em}
h1{font-size:40px;line-height:1.1;margin:6px 0 6px}
h2{font-size:26px;margin:56px 0 6px;padding-top:18px;border-top:1px dashed var(--line)}
h3{font-size:19px;margin:8px 0 4px}
code,pre{font-family:var(--mono);font-size:12.5px}
.kicker{font:600 12px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--miss)}
.lede{color:var(--muted);max-width:760px;margin:0}
.hero{display:grid;grid-template-columns:auto 1fr;gap:36px;align-items:center;margin-top:30px}
.ring{width:176px;height:176px}
.ring .track{fill:none;stroke:var(--line);stroke-width:12}
.ring .value{fill:none;stroke-width:12;stroke-linecap:round;transform:rotate(-90deg);transform-origin:50% 50%}
.ring text{font-family:var(--serif);fill:var(--ink)}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.stat b{display:block;font:600 28px/1.1 var(--serif)}
.stat span{color:var(--muted);font-size:13px}
.stat.critical b{color:var(--critical)}.stat.high b{color:var(--high)}.stat.medium b{color:var(--medium)}
.legend{display:flex;gap:22px;flex-wrap:wrap;color:var(--muted);font-size:13px;margin:10px 0 18px}
.legend i{display:inline-block;width:26px;height:14px;border-radius:4px;vertical-align:-2px;margin-right:6px}
.legend .solid{border:1.5px solid var(--ink);background:var(--panel)}
.legend .dash{border:1.5px dashed var(--miss);background:var(--miss-fill)}
.legend .dash.inc{border-color:var(--incons);background:var(--incons-fill)}
.legend .dash.stk{border-color:var(--stuck);background:var(--stuck-fill)}
.flowcard{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px 18px;margin:16px 0;overflow-x:auto}
.flowcard h3{margin:0 0 4px}.flowcard .meta{margin:0 0 6px}
svg.flow{display:block;max-width:none}
svg.flow text{font-family:var(--sans);fill:var(--ink)}
svg.flow .box{fill:var(--panel);stroke:var(--ink);stroke-width:1.4}
svg.flow .box.external{stroke-dasharray:2 3}
svg.flow .step{font-weight:600;font-size:13px}
svg.flow .comp{font-size:11px;fill:var(--muted)}
svg.flow .effect{font-size:11px;fill:var(--accent)}
svg.flow .happy{stroke:var(--ink);stroke-width:1.4}
svg.flow .arrowhead{fill:var(--ink)}
svg.flow .arrowhead-miss{fill:var(--incons)}
svg.flow .drop{stroke:var(--muted);stroke-width:1.2}
svg.flow .drop.missing{stroke:var(--miss);stroke-dasharray:4 4}
svg.flow .branch{fill:var(--paper);stroke:var(--muted);stroke-width:1.1}
svg.flow .ghost{fill:var(--miss-fill);stroke:var(--miss);stroke-width:1.6;stroke-dasharray:6 5}
svg.flow .ghost.inconsistent{fill:var(--incons-fill);stroke:var(--incons)}
svg.flow .ghost.stuck{fill:var(--stuck-fill);stroke:var(--stuck)}
svg.flow .outcome{font:600 10.5px var(--mono)}
svg.flow .detail{font-size:11px;fill:var(--muted)}
svg.flow .miss-text{font-size:11px;font-weight:600;fill:var(--miss)}
svg.flow .arc{fill:none;stroke:var(--incons);stroke-width:1.5;stroke-dasharray:5 5}
svg.flow .arc-label{font-size:10.5px;fill:var(--incons);font-weight:600}
svg.flow .end{fill:var(--panel);stroke:var(--ink);stroke-width:3}
.cats{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;margin-top:14px}
.cat-card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.cat-card b{font:600 30px/1 var(--serif)}
.cat-card.zero b{color:var(--ok)}.cat-card:not(.zero) b{color:var(--miss)}
.cat-card span{display:block;color:var(--muted);font-size:13px;margin-top:6px}
.gap{background:var(--panel);border:1px solid var(--line);border-left:5px solid var(--low);border-radius:12px;padding:16px 20px;margin:14px 0}
.gap.sev-critical{border-left-color:var(--critical)}.gap.sev-high{border-left-color:var(--high)}.gap.sev-medium{border-left-color:var(--medium)}
.gap.is-accepted{opacity:.7}
.gap header{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.pill{font:700 11px/1 var(--mono);text-transform:uppercase;letter-spacing:.08em;padding:5px 8px;border-radius:99px;color:#fff;background:var(--low)}
.pill.sev-critical{background:var(--critical)}.pill.sev-high{background:var(--high)}.pill.sev-medium{background:var(--medium)}
.cat,.tag{font:600 11px/1 var(--mono);color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
.tag{border:1px dashed var(--muted);border-radius:99px;padding:4px 7px}.tag.ok{color:var(--ok);border-color:var(--ok)}
.meta{color:var(--muted);font-size:13px;margin:0 0 10px}
.label{display:block;font:700 11px/1.6 var(--mono);text-transform:uppercase;letter-spacing:.1em;color:var(--muted)}
.build{border-left:3px dashed var(--miss);padding-left:12px}
.accepted{color:var(--ok)}
.path{margin:6px 0 10px;line-height:2.1}
.chip{display:inline-block;font:12px/1.2 var(--mono);padding:4px 8px;border-radius:7px;border:1px solid var(--line);background:var(--paper);white-space:nowrap}
.chip.ko{border:1.5px dashed var(--miss);color:var(--miss);background:var(--miss-fill)}
.sep{color:var(--muted);margin:0 5px}
.evidence{color:var(--muted);font-size:13px;margin:6px 0}
details summary{cursor:pointer;color:var(--accent);font-size:13px}
pre{background:var(--paper);border:1px dashed var(--line);border-radius:8px;padding:12px;overflow-x:auto}
.gid{color:var(--muted);font-size:12px;margin:8px 0 0}
table{width:100%;border-collapse:collapse;background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden;font-size:13.5px}
th,td{text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:top}
th{font:700 11px/1.4 var(--mono);text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
td.num{text-align:right;font-family:var(--mono);white-space:nowrap}
.meter{display:inline-block;width:120px;height:8px;border-radius:9px;background:var(--line);vertical-align:middle;overflow:hidden}
.meter i{display:block;height:100%;background:var(--accent)}
.v{font:700 11px/1 var(--mono);text-transform:uppercase;letter-spacing:.06em;padding:4px 7px;border-radius:6px;white-space:nowrap}
.v-handled{color:var(--ok);border:1px solid var(--ok)}.v-unhandled,.v-unbounded{color:var(--miss);border:1.5px dashed var(--miss)}
.v-inconsistent{color:var(--incons);border:1.5px dashed var(--incons)}.v-stuck{color:var(--stuck);border:1.5px dashed var(--stuck)}
.warn{background:var(--stuck-fill);border:1px dashed var(--stuck);border-radius:12px;padding:12px 18px}
footer{margin-top:60px;color:var(--muted);font-size:12.5px;border-top:1px dashed var(--line);padding-top:16px}
@media (max-width:760px){.hero{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,1fr)}h1{font-size:30px}}
@media print{html{background:#fff}.flowcard,.gap{break-inside:avoid}}
`;

function ring(score: number): string {
  const r = 70;
  const c = 2 * Math.PI * r;
  const color = score >= 80 ? 'var(--ok)' : score >= 50 ? 'var(--medium)' : 'var(--miss)';
  return `<svg class="ring" viewBox="0 0 176 176" role="img" aria-label="${score}/100">
<circle class="track" cx="88" cy="88" r="${r}"/>
<circle class="value" cx="88" cy="88" r="${r}" style="stroke:${color}" stroke-dasharray="${((score / 100) * c).toFixed(1)} ${c.toFixed(1)}"/>
<text x="88" y="92" text-anchor="middle" font-size="46" font-weight="600">${score}</text>
<text x="88" y="118" text-anchor="middle" font-size="13" style="fill:var(--muted)">/ 100</text>
</svg>`;
}

/** Renders the report. Pass the model to draw the flow blueprints. */
export function toHtml(report: Report, model?: SystemModel): string {
  const lang = report.lang;
  const s = report.summary;
  const cov = report.coverage;
  const flows = model?.flows ?? [];
  const coverageRows: Array<[string, number, number]> = [
    [ui(lang, 'scenariosHandled'), cov.scenarios.handled, cov.scenarios.total],
    [ui(lang, 'outcomesHandled'), cov.outcomes.handled, cov.outcomes.total],
    [ui(lang, 'handoffsVerified'), cov.handoffs.verified, cov.handoffs.total],
    [ui(lang, 'invariantsVerified'), cov.invariants.verified, cov.invariants.total],
    [ui(lang, 'rulesEnforced'), cov.rules.enforced, cov.rules.total],
    [ui(lang, 'recoverable'), cov.dependencies.recoverable, cov.dependencies.total],
    [ui(lang, 'statesHealthy'), cov.states.healthy, cov.states.total],
    [ui(lang, 'owned'), cov.ownership.owned, cov.ownership.total],
  ];
  const scenarioTable = (flow: Flow): string => {
    const rows = report.scenarios.filter((x) => x.flow === flow.id);
    return `<table><thead><tr><th>#</th><th>${esc(ui(lang, 'scenario'))}</th><th>${esc(ui(lang, 'verdict'))}</th></tr></thead><tbody>
${rows.map((x, i) => `<tr><td class="num">${i + 1}</td><td class="path">${chipPath(x)}${x.endState ? ` <span class="sep">⇒</span><code>${esc(x.endState)}</code>` : ''}${x.dangling.length ? ` <span class="v v-inconsistent">${esc(x.dangling.join(', '))}</span>` : ''}</td><td><span class="v v-${x.verdict}">${esc(verdictLabel(lang, x.verdict))}</span></td></tr>`).join('\n')}
</tbody></table>`;
  };
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="referrer" content="no-referrer">
<title>${esc(ui(lang, 'title'))} — ${esc(report.model.name)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<p class="kicker">${esc(ui(lang, 'title'))}</p>
<h1>${esc(report.model.name)}</h1>
<p class="lede">${esc(report.model.description ?? ui(lang, 'tagline'))}</p>
<section class="hero">
${ring(report.score)}
<div>
<p class="label">${esc(ui(lang, 'completeness'))}</p>
<div class="stats">
<div class="stat critical"><b>${s.bySeverity.critical}</b><span>${esc(severityCountLabel(lang, 'critical', s.bySeverity.critical))}</span></div>
<div class="stat high"><b>${s.bySeverity.high}</b><span>${esc(severityCountLabel(lang, 'high', s.bySeverity.high))}</span></div>
<div class="stat medium"><b>${s.bySeverity.medium}</b><span>${esc(severityCountLabel(lang, 'medium', s.bySeverity.medium))}</span></div>
<div class="stat"><b>${s.bySeverity.low}</b><span>${esc(severityCountLabel(lang, 'low', s.bySeverity.low))}</span></div>
</div>
<p class="meta" style="margin-top:12px">${cov.scenarios.total} ${esc(ui(lang, 'scenarios').toLowerCase())} ${esc(ui(lang, 'generated'))} · ${(['handled', 'unhandled', 'inconsistent', 'stuck', 'unbounded'] as const).filter((v) => v === 'handled' || cov.scenarios[v] > 0).map((v) => esc(verdictCount(lang, v, cov.scenarios[v]))).join(' · ')}${s.accepted ? ` · ${esc(acceptedCount(lang, s.accepted))}` : ''}</p>
</div>
</section>

${flows.length ? `<h2>${esc(ui(lang, 'missingLayer'))}</h2>
<p class="lede">${esc(ui(lang, 'missingLayerHint'))}</p>
<div class="legend"><span><i class="solid"></i>${lang === 'es' ? 'existe' : 'exists'}</span><span><i class="dash"></i>${esc(ui(lang, 'noAnswer'))}</span><span><i class="dash inc"></i>${esc(verdictLabel(lang, 'inconsistent'))} / ${esc(ui(lang, 'unverified'))}</span><span><i class="dash stk"></i>${esc(verdictLabel(lang, 'stuck'))}</span></div>
${flows.map((f) => `<div class="flowcard"><h3>${esc(f.name)}</h3><p class="meta">${esc(f.id)}${f.owner ? ` · ${esc(f.owner)}` : ''}${f.entity ? ` · ${esc(f.entity)}` : ''}</p>${flowDiagram(report, model as SystemModel, f)}</div>`).join('\n')}` : ''}

<h2>${esc(ui(lang, 'byCategory'))}</h2>
<div class="cats">
${CATEGORIES.map((c) => `<div class="cat-card${s.byCategory[c] === 0 ? ' zero' : ''}"><b>${s.byCategory[c]}</b><span>${esc(categoryLabel(lang, c))}</span></div>`).join('\n')}
</div>

<h2>${esc(ui(lang, 'allGaps'))}</h2>
${report.gaps.length === 0 ? `<p>${esc(ui(lang, 'noGaps'))}</p>` : report.gaps.map((g) => gapCard(report, g)).join('\n')}

${flows.length ? `<h2>${esc(ui(lang, 'matrix'))}</h2>
${flows.map((f) => `<h3>${esc(f.name)}</h3>${scenarioTable(f)}`).join('\n')}` : ''}

<h2>${esc(ui(lang, 'coverage'))}</h2>
<table><tbody>
${coverageRows.filter(([, , total]) => total > 0).map(([label, done, total]) => `<tr><td>${esc(label)}</td><td class="num"><span class="meter"><i style="width:${Math.round((100 * done) / total)}%"></i></span></td><td class="num">${done}/${total}</td><td class="num">${pct(done, total)}</td></tr>`).join('\n')}
</tbody></table>

${report.warnings.length ? `<h2>${esc(ui(lang, 'warnings'))}</h2><div class="warn"><ul>${report.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}

<footer>${esc(ui(lang, 'generatedBy'))} The Missing Layer ${esc(VERSION)} · ${esc(report.generatedAt)}${report.model.source ? ` · ${esc(ui(lang, 'model'))}: ${esc(report.model.source)}` : ''}</footer>
</main>
</body>
</html>
`;
}
