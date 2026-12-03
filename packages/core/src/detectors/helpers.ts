// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.
import type { Check, Component, DetectorContext, Effect, Flow, Scenario, Severity, Step, SystemModel } from '../types.js';
import { listJoin } from '../util.js';

export function bump(s: Severity, times = 1): Severity {
  const order: Severity[] = ['low', 'medium', 'high', 'critical'];
  return order[Math.min(order.length - 1, order.indexOf(s) + times)] as Severity;
}

export function componentOf(model: SystemModel, id: string | undefined): Component | undefined {
  return id ? model.components.find((c) => c.id === id) : undefined;
}

export function flowOf(model: SystemModel, id: string): Flow | undefined {
  return model.flows.find((f) => f.id === id);
}

export function stepOf(flow: Flow | undefined, id: string | undefined): Step | undefined {
  return flow?.steps.find((s) => s.id === id);
}

/** All effects in the model, with the step and flow that produce them. */
export function effectsOf(model: SystemModel): Array<{ effect: Effect; step: Step; flow: Flow }> {
  return model.flows.flatMap((flow) => flow.steps.filter((s) => s.effect).map((step) => ({ effect: step.effect as Effect, step, flow })));
}

export function effectById(model: SystemModel, id: string): Effect | undefined {
  return effectsOf(model).find((e) => e.effect.id === id)?.effect;
}

/** A flow matters more when it moves money, touches a critical component or is marked critical. */
export function isCriticalFlow(model: SystemModel, flow: Flow): boolean {
  return flow.critical || flow.steps.some((s) => s.effect?.money || componentOf(model, s.component)?.critical === true);
}

/** Checks that verify any of the given ids. */
export function checksFor(model: SystemModel, ...ids: string[]): Check[] {
  return model.checks.filter((c) => c.verifies.some((v) => ids.includes(v)));
}

export function subject(flow: Flow, step?: Step): string {
  return step ? `${flow.name} › ${step.action}` : flow.name;
}

export function quote(ctx: DetectorContext, text: string): string {
  return ctx.lang === 'es' ? `«${text}»` : `“${text}”`;
}

export function and(ctx: DetectorContext, items: string[]): string {
  return listJoin(items, ctx.t('and', 'y'));
}

/** "fails", "times out", "is rejected"… in the report language. */
export function outcomePhrase(ctx: DetectorContext, outcome: string): string {
  const o = outcome.toLowerCase();
  if (/^(failure|failed|fail|error)$/.test(o)) return ctx.t('fails', 'falla');
  if (/time.?out/.test(o)) return ctx.t('times out', 'no responde a tiempo');
  if (/reject|declin|denied|refus/.test(o)) return ctx.t(`is ${o}`, o === 'rejected' ? 'es rechazado' : `termina en «${outcome}»`);
  return ctx.t(`ends in “${outcome}”`, `termina en «${outcome}»`);
}

export function effectLabels(model: SystemModel, ids: string[]): string[] {
  return ids.map((id) => effectById(model, id)?.label ?? id);
}

/** Path of a scenario as prose: `Charge card ✓ → Reserve stock ✗ failure`. */
export function pathText(scenario: Scenario): string {
  return scenario.path.map((s) => `${s.label} ${s.happy ? '✓' : `✗ ${s.outcome}`}`).join(' → ');
}

/** Last step of a scenario path. */
export function lastOf(scenario: Scenario): Scenario['path'][number] {
  return scenario.path[scenario.path.length - 1] as Scenario['path'][number];
}

/** One scenario per key, keeping the shortest. */
export function firstBy<T>(items: T[], key: (item: T) => string, size: (item: T) => number): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) {
    const k = key(item);
    const current = map.get(k);
    if (!current || size(item) < size(current)) map.set(k, item);
  }
  return map;
}

/** Indents a YAML fragment under a comment that says where it goes. */
export function snippet(where: string, body: string): string {
  return `# ${where}\n${body.trimEnd()}`;
}
