// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.
import type { Comparison } from '../compare.js';
import { acceptedCount, categoryLabel, CATEGORY_SHORT, gapCount, severityCount, severityLabel, ui, verdictCount, verdictLabel } from '../i18n.js';
import { describePath } from '../scenarios.js';
import { CATEGORIES } from '../types.js';
import type { Gap, Report, Scenario, Severity } from '../types.js';
import { bar, firstLocation, pct, wrap } from './common.js';

export interface TextOptions {
  color?: boolean;
  width?: number;
  /** Show at most this many gaps in detail (default: all). */
  limit?: number;
  /** Include the YAML fix for each gap. */
  verbose?: boolean;
}

const ANSI = {
  reset: '\u001b[0m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  red: '\u001b[31m',
  yellow: '\u001b[33m',
  magenta: '\u001b[35m',
  cyan: '\u001b[36m',
  green: '\u001b[32m',
  gray: '\u001b[90m',
};

function painter(color: boolean) {
  return (code: keyof typeof ANSI, text: string): string => (color ? `${ANSI[code]}${text}${ANSI.reset}` : text);
}

const SEVERITY_COLOR: Record<Severity, keyof typeof ANSI> = { critical: 'magenta', high: 'red', medium: 'yellow', low: 'gray' };

function gapBlock(report: Report, gap: Gap, o: Required<Omit<TextOptions, 'limit'>>, paint: ReturnType<typeof painter>): string {
  const lang = report.lang;
  const lines: string[] = [];
  const tag = `[${severityLabel(lang, gap.severity).toUpperCase()}]`;
  lines.push(`${paint(SEVERITY_COLOR[gap.severity], paint('bold', tag))} ${paint('bold', gap.title)}`);
  const meta = [CATEGORY_SHORT[gap.category][lang], gap.subject, firstLocation(report, gap)].filter(Boolean).join(' · ');
  lines.push(paint('gray', wrap(meta, o.width, '  ')));
  if (gap.accepted) lines.push(paint('green', wrap(`${ui(lang, 'acceptedBecause')}: ${gap.accepted.reason}${gap.accepted.by ? ` (${gap.accepted.by})` : ''}`, o.width, '  ')));
  lines.push(wrap(`${ui(lang, 'why')}: ${gap.explanation}`, o.width, '  '));
  lines.push(paint('cyan', wrap(`${ui(lang, 'build')}: ${gap.suggestion}`, o.width, '  ')));
  if (o.verbose && gap.snippet) {
    lines.push(paint('gray', gap.snippet.split('\n').map((l) => `    ${l}`).join('\n')));
  }
  lines.push(paint('dim', `  ${ui(lang, 'id')}: ${gap.id}${gap.inferred ? ` (${ui(lang, 'inferred')})` : ''}`));
  return lines.join('\n');
}

export function toText(report: Report, options: TextOptions = {}): string {
  const o = { color: options.color ?? false, width: Math.min(Math.max(options.width ?? 100, 60), 140), verbose: options.verbose ?? false };
  const paint = painter(o.color);
  const lang = report.lang;
  const out: string[] = [];
  const source = report.model.source ? ` (${report.model.source})` : '';
  out.push(`${paint('bold', ui(lang, 'title').toUpperCase())} · ${report.model.name}${source}`);
  out.push(paint('gray', ui(lang, 'tagline')));
  out.push('');
  const scoreColor = report.score >= 80 ? 'green' : report.score >= 50 ? 'yellow' : 'red';
  out.push(`${ui(lang, 'completeness')}  ${paint('bold', paint(scoreColor, `${report.score}/100`))}  ${paint(scoreColor, bar(report.score / 100, 24))}`);
  const s = report.summary;
  const sev = (['critical', 'high', 'medium', 'low'] as const)
    .filter((k) => s.bySeverity[k] > 0)
    .map((k) => paint(SEVERITY_COLOR[k], severityCount(lang, k, s.bySeverity[k])))
    .join(' · ');
  out.push(`${gapCount(lang, s.open)}${sev ? `: ${sev}` : ''}${s.accepted ? paint('gray', `   (${acceptedCount(lang, s.accepted)})`) : ''}`);
  const c = report.coverage.scenarios;
  const verdicts = (['handled', 'unhandled', 'inconsistent', 'stuck', 'unbounded'] as const)
    .filter((v) => c[v] > 0)
    .map((v) => verdictCount(lang, v, c[v]))
    .join(' · ');
  out.push(`${ui(lang, 'scenarios')}: ${c.total} ${ui(lang, 'generated')}${verdicts ? ` · ${verdicts}` : ''}`);
  out.push('');

  if (s.open > 0) {
    out.push(paint('bold', ui(lang, 'byCategory')));
    const max = Math.max(1, ...CATEGORIES.map((k) => s.byCategory[k]));
    for (const k of CATEGORIES) {
      const n = s.byCategory[k];
      if (n === 0) continue;
      out.push(`  ${categoryLabel(lang, k).padEnd(42)} ${paint('red', '▮'.repeat(Math.max(1, Math.round((n / max) * 16))))} ${n}`);
    }
    out.push('');
  }

  const shown = options.limit === undefined ? report.gaps : report.gaps.slice(0, options.limit);
  if (report.gaps.length === 0) out.push(paint('green', ui(lang, 'noGaps')));
  for (const gap of shown) {
    out.push(gapBlock(report, gap, o, paint));
    out.push('');
  }
  if (shown.length < report.gaps.length) {
    out.push(paint('gray', lang === 'es' ? `… y ${report.gaps.length - shown.length} vacíos más (usa --all).` : `… and ${report.gaps.length - shown.length} more gaps (use --all).`));
    out.push('');
  }

  const cov = report.coverage;
  out.push(paint('bold', ui(lang, 'coverage')));
  const rows: Array<[string, number, number]> = [
    [ui(lang, 'scenariosHandled'), cov.scenarios.handled, cov.scenarios.total],
    [ui(lang, 'outcomesHandled'), cov.outcomes.handled, cov.outcomes.total],
    [ui(lang, 'handoffsVerified'), cov.handoffs.verified, cov.handoffs.total],
    [ui(lang, 'invariantsVerified'), cov.invariants.verified, cov.invariants.total],
    [ui(lang, 'rulesEnforced'), cov.rules.enforced, cov.rules.total],
    [ui(lang, 'recoverable'), cov.dependencies.recoverable, cov.dependencies.total],
    [ui(lang, 'statesHealthy'), cov.states.healthy, cov.states.total],
    [ui(lang, 'owned'), cov.ownership.owned, cov.ownership.total],
  ];
  for (const [label, done, total] of rows) {
    if (total === 0) continue;
    out.push(`  ${label.padEnd(40)} ${bar(done / total, 12)} ${`${done}/${total}`.padStart(7)}  ${pct(done, total)}`);
  }
  if (report.warnings.length > 0) {
    out.push('');
    out.push(paint('yellow', ui(lang, 'warnings')));
    for (const w of report.warnings) out.push(paint('yellow', wrap(`! ${w}`, o.width, '  ')));
  }
  return `${out.join('\n')}\n`;
}

/** One line per scenario: verdict, path, what is left. */
export function scenariosToText(report: Report, options: { color?: boolean; flow?: string; all?: boolean } = {}): string {
  const paint = painter(options.color ?? false);
  const lang = report.lang;
  const out: string[] = [];
  const list = report.scenarios.filter((x) => !options.flow || x.flow === options.flow).filter((x) => options.all || x.verdict !== 'handled' || x.ending === 'success');
  const colorOf = (v: Scenario['verdict']): keyof typeof ANSI => (v === 'handled' ? 'green' : v === 'unhandled' ? 'red' : v === 'inconsistent' ? 'magenta' : 'yellow');
  let current = '';
  for (const sc of list) {
    if (sc.flow !== current) {
      current = sc.flow;
      if (out.length) out.push('');
      out.push(paint('bold', `${ui(lang, 'flows').slice(0, -1)} ${sc.flow}`));
    }
    const verdict = paint(colorOf(sc.verdict), verdictLabel(lang, sc.verdict).padEnd(14));
    const extra = [
      sc.endState ? `→ ${sc.endState}` : '',
      sc.dangling.length ? `${ui(lang, 'dangling')}: ${sc.dangling.join(', ')}` : '',
      sc.uncertain.length ? `? ${sc.uncertain.join(', ')}` : '',
    ].filter(Boolean).join('  ');
    out.push(`  ${verdict} ${describePath(sc)}${extra ? paint('gray', `  ${extra}`) : ''}`);
  }
  const hidden = report.scenarios.filter((x) => !options.flow || x.flow === options.flow).length - list.length;
  if (hidden > 0) out.push(paint('gray', lang === 'es' ? `\n(${hidden} escenarios de falla con respuesta ocultos; usa --all)` : `\n(${hidden} handled failure scenarios hidden; use --all)`));
  return `${out.join('\n')}\n`;
}

export function comparisonToText(cmp: Comparison, lang: Report['lang'], color = false): string {
  const paint = painter(color);
  const out: string[] = [];
  const delta = cmp.after.score - cmp.before.score;
  out.push(paint('bold', `${ui(lang, 'completeness')}: ${cmp.before.score} → ${cmp.after.score} (${delta >= 0 ? '+' : ''}${delta})`));
  out.push(`${ui(lang, 'before')}: ${cmp.before.open} ${ui(lang, 'gaps')} · ${ui(lang, 'after')}: ${cmp.after.open} ${ui(lang, 'gaps')}`);
  const section = (title: string, gaps: Gap[], mark: string, colorName: keyof typeof ANSI): void => {
    if (gaps.length === 0) return;
    out.push('');
    out.push(paint('bold', `${title} (${gaps.length})`));
    for (const g of gaps) out.push(paint(colorName, `  ${mark} [${severityLabel(lang, g.severity)}] ${g.title}`));
  };
  section(ui(lang, 'closed'), cmp.closed, '✓', 'green');
  section(ui(lang, 'opened'), cmp.opened, '+', 'red');
  section(ui(lang, 'remaining'), cmp.remaining, '·', 'gray');
  return `${out.join('\n')}\n`;
}
