// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.
import type { Comparison } from '../compare.js';
import { acceptedCount, categoryLabel, CATEGORY_SHORT, gapCount, severityLabel, ui, verdictLabel } from '../i18n.js';
import { describePath } from '../scenarios.js';
import { CATEGORIES } from '../types.js';
import type { Report, Severity } from '../types.js';
import { VERSION } from '../version.js';
import { firstLocation, md, pct } from './common.js';

const ICON: Record<Severity, string> = { critical: '🟣', high: '🔴', medium: '🟠', low: '⚪' };

/** Fenced block that cannot be closed early by the content. */
function fence(text: string, lang = ''): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}${lang}\n${text}\n${ticks}`;
}

export function toMarkdown(report: Report, options: { limit?: number } = {}): string {
  const lang = report.lang;
  const out: string[] = [];
  out.push(`## ${ui(lang, 'title')} — ${md(report.model.name)}`);
  out.push('');
  out.push(`**${ui(lang, 'completeness')}: ${report.score}/100** · ${gapCount(lang, report.summary.open)}${report.summary.accepted ? ` · ${acceptedCount(lang, report.summary.accepted)}` : ''} · ${report.coverage.scenarios.total} ${ui(lang, 'scenarios').toLowerCase()}`);
  out.push('');
  out.push(`| ${lang === 'es' ? 'Tipo' : 'Kind'} | ${ui(lang, 'gaps')} |`);
  out.push('| --- | ---: |');
  for (const c of CATEGORIES) out.push(`| ${categoryLabel(lang, c)} | ${report.summary.byCategory[c]} |`);
  out.push('');
  const gaps = options.limit === undefined ? report.gaps : report.gaps.slice(0, options.limit);
  if (report.gaps.length === 0) out.push(`✅ ${ui(lang, 'noGaps')}`);
  for (const gap of gaps) {
    out.push(`### ${ICON[gap.severity]} ${md(gap.title)}`);
    out.push('');
    out.push(`*${severityLabel(lang, gap.severity)} · ${CATEGORY_SHORT[gap.category][lang]} · ${md(gap.subject)} · \`${firstLocation(report, gap).replace(/`/g, "'")}\`*${gap.accepted ? ` — ✅ ${ui(lang, 'acceptedBecause')}: ${md(gap.accepted.reason)}` : ''}`);
    out.push('');
    if (gap.scenario) out.push(`**${ui(lang, 'scenario')}:** ${md(describePath(gap.scenario))}`, '');
    out.push(`**${ui(lang, 'why')}:** ${md(gap.explanation)}`);
    out.push('');
    out.push(`**${ui(lang, 'build')}:** ${md(gap.suggestion)}`);
    out.push('');
    if (gap.snippet) {
      out.push('<details><summary>' + ui(lang, 'fix') + '</summary>');
      out.push('');
      out.push(fence(gap.snippet, 'yaml'));
      out.push('');
      out.push('</details>');
      out.push('');
    }
    out.push(`<sub>${ui(lang, 'id')}: \`${gap.id.replace(/`/g, "'")}\`</sub>`);
    out.push('');
  }
  if (gaps.length < report.gaps.length) out.push(`_… ${report.gaps.length - gaps.length} more._`, '');
  const cov = report.coverage;
  out.push(`#### ${ui(lang, 'coverage')}`);
  out.push('');
  out.push('| | | |');
  out.push('| --- | ---: | ---: |');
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
  for (const [label, done, total] of rows) if (total > 0) out.push(`| ${label} | ${done}/${total} | ${pct(done, total)} |`);
  out.push('');
  const verdicts = (['unhandled', 'inconsistent', 'stuck', 'unbounded'] as const).filter((v) => cov.scenarios[v] > 0);
  if (verdicts.length) out.push(verdicts.map((v) => `${verdictLabel(lang, v)}: ${cov.scenarios[v]}`).join(' · '), '');
  out.push(`<sub>${ui(lang, 'generatedBy')} The Missing Layer ${VERSION}</sub>`);
  return `${out.join('\n')}\n`;
}

export function comparisonToMarkdown(cmp: Comparison, lang: Report['lang']): string {
  const delta = cmp.after.score - cmp.before.score;
  const out = [`## ${ui(lang, 'completeness')}: ${cmp.before.score} → ${cmp.after.score} (${delta >= 0 ? '+' : ''}${delta})`, ''];
  const list = (title: string, items: Comparison['closed'], mark: string): void => {
    if (items.length === 0) return;
    out.push(`### ${title} (${items.length})`, '');
    for (const g of items) out.push(`- ${mark} **${severityLabel(lang, g.severity)}** ${md(g.title)}`);
    out.push('');
  };
  list(ui(lang, 'closed'), cmp.closed, '✅');
  list(ui(lang, 'opened'), cmp.opened, '🆕');
  list(ui(lang, 'remaining'), cmp.remaining, '⏳');
  return `${out.join('\n')}\n`;
}
