// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/**
 * The engine: simulate every flow, run every detector, mark accepted gaps, measure coverage and score the design.
 *
 *   const { model, warnings } = loadModel(yamlText, 'shop.yaml');
 *   const report = analyze(model, { lang: 'es', warnings });
 */
import { BUILT_IN_DETECTORS, handoffCovered, handoffsOf, ruleEnforced } from './detectors/index.js';
import { componentOf } from './detectors/helpers.js';
import { loadModel } from './model.js';
import { simulate } from './scenarios.js';
import { CATEGORIES, SEVERITIES } from './types.js';
import type { AnalyzeOptions, Coverage, DetectorContext, Gap, GapCategory, GapDraft, Report, Severity, SystemModel } from './types.js';
import { clean } from './util.js';
import { TOOL_NAME, VERSION } from './version.js';

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const PENALTY: Record<Severity, number> = { critical: 4, high: 2, medium: 0.75, low: 0.2 };
const MAX_PENALTY = 25;

function validDraft(d: GapDraft): string | undefined {
  if (!d || typeof d !== 'object') return 'not an object';
  if (typeof d.key !== 'string' || d.key === '') return 'missing "key"';
  if (!CATEGORIES.includes(d.category)) return `unknown category "${String(d.category)}"`;
  if (!SEVERITIES.includes(d.severity)) return `unknown severity "${String(d.severity)}"`;
  for (const f of ['title', 'explanation', 'suggestion', 'subject'] as const) if (typeof d[f] !== 'string') return `missing "${f}"`;
  return undefined;
}

function toGap(detector: string, d: GapDraft): Gap {
  const gap: Gap = {
    id: `${detector}:${d.key}`,
    detector,
    category: d.category,
    severity: d.severity,
    title: clean(d.title),
    explanation: clean(d.explanation),
    suggestion: clean(d.suggestion),
    subject: clean(d.subject),
    evidence: (d.evidence ?? []).filter((e) => typeof e === 'string').map(clean),
    locations: (d.locations ?? []).filter((l) => l && typeof l.path === 'string'),
    inferred: d.inferred === true,
  };
  if (d.scenario) gap.scenario = d.scenario;
  if (typeof d.snippet === 'string') gap.snippet = clean(d.snippet);
  return gap;
}

export function computeCoverage(model: SystemModel, scenarios: Report['scenarios'], gaps: Gap[]): Coverage {
  const count = (v: string): number => scenarios.filter((s) => s.verdict === v).length;
  let outcomes = 0;
  let answered = 0;
  for (const f of model.flows) {
    for (const s of f.steps) {
      for (const o of s.outcomes.slice(1)) {
        outcomes++;
        if (s.on[o] ?? s.on['otherwise']) answered++;
      }
    }
  }
  const checkIds = new Set(model.checks.map((c) => c.id));
  const handoffs = handoffsOf(model);
  const ownable = [...model.flows.map((f) => !!f.owner), ...model.components.filter((c) => c.declared && c.kind !== 'human').map((c) => !!c.owner)];
  const deps = model.dependencies.filter((d) => {
    const k = componentOf(model, d.to)?.kind;
    return d.mode === 'sync' && k !== 'ui' && k !== 'human';
  });
  const recoverable = deps.filter((d) => {
    const target = componentOf(model, d.to);
    const needsPlanB = target?.kind === 'external' || target?.critical === true;
    return !!d.timeout && (!needsPlanB || !!d.retry || !!d.fallback || d.circuitBreaker);
  });
  const states = model.entities.reduce((n, e) => n + e.states.length, 0);
  const stateGaps = gaps.filter((g) => g.category === 'state' && !g.accepted && g.detector !== 'missing-terminal').length;
  return {
    scenarios: { total: scenarios.length, handled: count('handled'), unhandled: count('unhandled'), inconsistent: count('inconsistent'), stuck: count('stuck'), unbounded: count('unbounded') },
    outcomes: { total: outcomes, handled: answered },
    rules: { total: model.rules.length, enforced: model.rules.filter((r) => ruleEnforced(model, r)).length },
    invariants: {
      total: model.invariants.length,
      verified: model.invariants.filter((i) => i.checkedBy.some((c) => checkIds.has(c)) || model.checks.some((c) => c.verifies.includes(i.id))).length,
    },
    handoffs: { total: handoffs.length, verified: handoffs.filter((h) => handoffCovered(model, h)).length },
    ownership: { total: ownable.length, owned: ownable.filter(Boolean).length },
    dependencies: { total: deps.length, recoverable: recoverable.length },
    states: { total: states, healthy: Math.max(0, states - stateGaps) },
  };
}

/**
 * Design completeness, 0–100: the average coverage of every dimension the model has, minus a penalty per open gap,
 * capped at 49 while a critical gap is open and at 79 while a high one is.
 */
export function computeScore(coverage: Coverage, gaps: Gap[]): number {
  const ratios: number[] = [];
  const add = (done: number, total: number): void => {
    if (total > 0) ratios.push(done / total);
  };
  add(coverage.scenarios.handled, coverage.scenarios.total);
  add(coverage.outcomes.handled, coverage.outcomes.total);
  add(coverage.rules.enforced, coverage.rules.total);
  add(coverage.invariants.verified, coverage.invariants.total);
  add(coverage.handoffs.verified, coverage.handoffs.total);
  add(coverage.ownership.owned, coverage.ownership.total);
  add(coverage.dependencies.recoverable, coverage.dependencies.total);
  add(coverage.states.healthy, coverage.states.total);
  const base = ratios.length === 0 ? 100 : (100 * ratios.reduce((a, b) => a + b, 0)) / ratios.length;
  const open = gaps.filter((g) => !g.accepted);
  const penalty = Math.min(MAX_PENALTY, open.reduce((n, g) => n + PENALTY[g.severity], 0));
  let score = Math.max(0, Math.min(100, base - penalty));
  if (open.some((g) => g.severity === 'critical')) score = Math.min(score, 49);
  else if (open.some((g) => g.severity === 'high')) score = Math.min(score, 79);
  return Math.round(score);
}

export function analyze(model: SystemModel, options: AnalyzeOptions & { warnings?: string[] } = {}): Report {
  const lang = options.lang ?? 'en';
  const t = (en: string, es: string): string => (lang === 'es' ? es : en);
  const warnings = [...(options.warnings ?? [])];
  const sim = simulate(model);
  if (sim.truncated.length > 0) warnings.push(`Scenario limit reached in flow(s) ${sim.truncated.join(', ')}: some paths were not explored`);
  const ctx: DetectorContext = { model, scenarios: sim.scenarios, derivedTransitions: sim.derived, lang, t };

  const plugins = options.plugins ?? [];
  const detectors = [...BUILT_IN_DETECTORS, ...plugins.flatMap((p) => p.detectors ?? [])].filter((d) => !options.categories || options.categories.includes(d.category));
  const gaps: Gap[] = [];
  const seen = new Set<string>();
  for (const detector of detectors) {
    let drafts: unknown;
    try {
      drafts = detector.detect(ctx);
    } catch (error) {
      warnings.push(`Detector "${detector.id}" failed and was skipped: ${(error as Error)?.message ?? String(error)}`);
      continue;
    }
    if (!Array.isArray(drafts)) {
      warnings.push(`Detector "${detector.id}" did not return a list and was skipped`);
      continue;
    }
    for (const draft of drafts as GapDraft[]) {
      const problem = validDraft(draft);
      if (problem) {
        warnings.push(`Detector "${detector.id}" returned an invalid gap (${problem}); it was skipped`);
        continue;
      }
      const gap = toGap(draft.detector ?? detector.id, draft);
      if (options.categories && !options.categories.includes(gap.category)) continue;
      if (seen.has(gap.id)) continue;
      seen.add(gap.id);
      gaps.push(gap);
    }
  }

  for (const a of model.accepted) {
    const wildcard = a.gap.endsWith('*');
    const matched = gaps.filter((g) => (wildcard ? g.id.startsWith(a.gap.slice(0, -1)) : g.id === a.gap));
    if (matched.length === 0) {
      warnings.push(`${a.ref.line ? `line ${a.ref.line}: ` : ''}Accepted gap "${a.gap}" matches nothing — it may be fixed already; remove it from "accepted"`);
      continue;
    }
    for (const g of matched) g.accepted = a.by ? { reason: a.reason, by: a.by } : { reason: a.reason };
  }

  const catRank = (c: GapCategory): number => CATEGORIES.indexOf(c);
  const lineOf = (g: Gap): number => g.locations[0]?.line ?? Number.MAX_SAFE_INTEGER;
  gaps.sort(
    (a, b) =>
      Number(!!a.accepted) - Number(!!b.accepted) ||
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      catRank(a.category) - catRank(b.category) ||
      lineOf(a) - lineOf(b) ||
      a.id.localeCompare(b.id),
  );

  const coverage = computeCoverage(model, sim.scenarios, gaps);
  const open = gaps.filter((g) => !g.accepted);
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, open.filter((g) => g.severity === s).length])) as Record<Severity, number>;
  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, open.filter((g) => g.category === c).length])) as Record<GapCategory, number>;

  const report: Report = {
    tool: { name: TOOL_NAME, version: VERSION },
    lang,
    generatedAt: (options.now ?? new Date()).toISOString(),
    model: {
      name: model.name,
      counts: {
        components: model.components.length,
        flows: model.flows.length,
        steps: model.flows.reduce((n, f) => n + f.steps.length, 0),
        entities: model.entities.length,
        events: model.events.length,
        rules: model.rules.length,
        invariants: model.invariants.length,
        checks: model.checks.length,
      },
    },
    score: computeScore(coverage, gaps),
    coverage,
    gaps,
    scenarios: sim.scenarios,
    summary: { open: open.length, accepted: gaps.length - open.length, bySeverity, byCategory },
    warnings,
  };
  if (model.description) report.model.description = model.description;
  if (model.source) report.model.source = model.source;

  let result = report;
  for (const plugin of plugins) {
    if (!plugin.transformReport) continue;
    try {
      const next = plugin.transformReport(result, ctx);
      if (next && typeof next === 'object' && Array.isArray(next.gaps)) result = next;
      else warnings.push(`Plugin "${plugin.name}" returned an invalid report from transformReport; ignored`);
    } catch (error) {
      warnings.push(`Plugin "${plugin.name}" failed in transformReport: ${(error as Error)?.message ?? String(error)}`);
    }
  }
  return result;
}

/** Convenience: read YAML/JSON text and analyze it in one call. */
export function analyzeText(text: string, options: AnalyzeOptions & { source?: string } = {}): Report {
  const { model, warnings } = loadModel(text, options.source);
  return analyze(model, { ...options, warnings });
}

/** Gaps at or above a severity that are not accepted — what a CI gate fails on. */
export function gapsAtOrAbove(report: Report, threshold: Severity): Gap[] {
  return report.gaps.filter((g) => !g.accepted && SEVERITY_RANK[g.severity] <= SEVERITY_RANK[threshold]);
}
