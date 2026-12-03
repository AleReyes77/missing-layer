// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Checks that are missing: hand-offs nobody reconciles, invariants nobody verifies, monitors nobody hears. */
import type { Detector, Effect, GapDraft, Step, SystemModel } from '../types.js';
import { checksFor, componentOf, isCriticalFlow, snippet, subject } from './helpers.js';

export interface Handoff {
  flow: string;
  from: { step: Step; effect: Effect; component: string };
  to: { step: Step; effect: Effect; component: string };
}

/**
 * Hand-offs the engine expects someone to verify: inside a flow, an effect in one component followed by an effect
 * in another component (consecutive effects, and every effect after one that moves money).
 */
export function handoffsOf(model: SystemModel): Handoff[] {
  const out: Handoff[] = [];
  for (const flow of model.flows) {
    const effects = flow.steps
      .filter((s) => s.effect && !s.effect.expires)
      .map((step) => ({ step, effect: step.effect as Effect, component: step.component ?? flow.entry ?? '' }))
      .filter((x) => x.component !== '');
    effects.forEach((a, i) => {
      effects.slice(i + 1).forEach((b, j) => {
        if (a.component === b.component) return;
        if (j !== 0 && !a.effect.money) return;
        if (out.some((h) => h.from.effect.id === a.effect.id && h.to.effect.id === b.effect.id)) return;
        out.push({ flow: flow.id, from: a, to: b });
      });
    });
  }
  return out;
}

/** Whether something declares or verifies the `a ⇒ b` hand-off. */
export function handoffCovered(model: SystemModel, h: Handoff): boolean {
  const a = h.from.effect.id;
  const b = h.to.effect.id;
  if (model.invariants.some((inv) => inv.when === a && inv.then === b)) return true;
  if (model.checks.some((c) => c.verifies.includes(a) && c.verifies.includes(b))) return true;
  return model.checks.some((c) => c.kind === 'reconciliation' && c.verifies.includes(h.flow));
}

export const unverifiedHandoff: Detector = {
  id: 'unverified-handoff',
  category: 'verification',
  summary: {
    en: 'Two systems must agree (paid ⇒ shipment registered), but nothing compares them: a lost hand-off stays invisible.',
    es: 'Dos sistemas deben coincidir (pagado ⇒ envío registrado), pero nada los compara: un traspaso perdido queda invisible.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const h of handoffsOf(model)) {
      if (handoffCovered(model, h)) continue;
      const flow = model.flows.find((f) => f.id === h.flow);
      if (!flow) continue;
      const a = componentOf(model, h.from.component)?.name ?? h.from.component;
      const b = componentOf(model, h.to.component)?.name ?? h.to.component;
      const money = h.from.effect.money || h.to.effect.money;
      const id = `${h.from.effect.id}-implies-${h.to.effect.id}`.replace(/[^\p{L}\p{N}._\-/:]/gu, '-');
      gaps.push({
        key: `${h.from.effect.id}=>${h.to.effect.id}`,
        category: 'verification',
        severity: money ? 'high' : 'medium',
        title: t(
          `Nothing verifies that “${h.from.effect.label}” is always followed by “${h.to.effect.label}”`,
          `Nada verifica que «${h.from.effect.label}» siempre vaya seguido de «${h.to.effect.label}»`,
        ),
        explanation: t(
          `“${h.from.effect.label}” lives in ${a} and “${h.to.effect.label}” in ${b}. Each side can report success while the hand-off between them is lost (a crash between both calls, a dropped message, a manual edit). No error is raised because no rule says both must match — so the first one to notice is the customer.`,
          `«${h.from.effect.label}» vive en ${a} y «${h.to.effect.label}» en ${b}. Cada lado puede reportar éxito mientras el traspaso entre ellos se pierde (una caída entre ambas llamadas, un mensaje perdido, una edición manual). No aparece ningún error porque ninguna regla dice que ambos deben coincidir, así que el primero en notarlo es el cliente.`,
        ),
        suggestion: t(
          `Declare the invariant and a reconciliation check that compares both sides on a schedule and alerts an owner.`,
          `Declara el invariante y una verificación de conciliación que compare ambos lados periódicamente y avise a un responsable.`,
        ),
        subject: subject(flow, h.to.step),
        evidence: [
          t(`${h.from.step.action} → ${h.from.effect.label} (${a})`, `${h.from.step.action} → ${h.from.effect.label} (${a})`),
          t(`${h.to.step.action} → ${h.to.effect.label} (${b})`, `${h.to.step.action} → ${h.to.effect.label} (${b})`),
        ],
        locations: [h.from.step.ref, h.to.step.ref],
        inferred: true,
        snippet: snippet(
          'invariants / checks',
          `invariants:\n  - id: ${id}\n    statement: Every ${h.from.effect.label} has a ${h.to.effect.label}\n    when: ${h.from.effect.id}\n    then: ${h.to.effect.id}\n    within: 1h\n    checkedBy: [reconcile-${h.to.effect.id.replace(/\W+/g, '-')}]\nchecks:\n  - id: reconcile-${h.to.effect.id.replace(/\W+/g, '-')}\n    kind: reconciliation\n    verifies: [${id}]\n    schedule: hourly\n    alertsTo: ${flow.owner ?? '<team>'}`,
        ),
      });
    }
    return gaps;
  },
};

export const unverifiedInvariant: Detector = {
  id: 'unverified-invariant',
  category: 'verification',
  summary: {
    en: 'An invariant is written down, but no check ever verifies it.',
    es: 'Un invariante está escrito, pero ninguna verificación lo comprueba.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const checkIds = new Set(model.checks.map((c) => c.id));
    return model.invariants
      .filter((inv) => !inv.checkedBy.some((c) => checkIds.has(c)) && checksFor(model, inv.id).length === 0)
      .map((inv) => {
        const money = [inv.when, inv.then].some((id) => model.flows.some((f) => f.steps.some((s) => s.effect?.id === id && s.effect?.money === true)));
        return {
          key: inv.id,
          category: 'verification' as const,
          severity: money ? ('high' as const) : ('medium' as const),
          title: t(`“${inv.statement}” is assumed, not verified`, `«${inv.statement}» se da por hecho, no se verifica`),
          explanation: t(
            'Everybody relies on this invariant, but no check compares the data against it. When it breaks, nothing breaks loudly: the data just drifts.',
            'Todos confían en este invariante, pero ninguna verificación compara los datos contra él. Cuando se rompe, nada falla de forma visible: los datos simplemente se desvían.',
          ),
          suggestion: t('Add a reconciliation or monitor check that verifies it and alerts an owner.', 'Agrega una verificación de conciliación o monitoreo que lo compruebe y avise a un responsable.'),
          subject: inv.statement,
          locations: [inv.ref],
          snippet: snippet('checks', `- id: verify-${inv.id}\n  kind: reconciliation\n  verifies: [${inv.id}]\n  schedule: hourly\n  alertsTo: <team>`),
        };
      });
  },
};

export const silentCheck: Detector = {
  id: 'silent-check',
  category: 'verification',
  summary: {
    en: 'A monitor or reconciliation finds problems, but tells nobody (no alert target, no owner).',
    es: 'Un monitoreo o conciliación encuentra problemas, pero no le avisa a nadie (sin destinatario ni responsable).',
  },
  detect(ctx) {
    const { model, t } = ctx;
    return model.checks
      .filter((c) => (c.kind === 'reconciliation' || c.kind === 'monitor' || c.kind === 'alert') && !c.alertsTo && !c.owner)
      .map((c) => ({
        key: c.id,
        category: 'verification' as const,
        severity: 'medium' as const,
        title: t(`“${c.name}” finds problems that nobody hears about`, `«${c.name}» encuentra problemas de los que nadie se entera`),
        explanation: t(
          'A check that fails silently is a log line, not a check. The discrepancy is found and then waits until somebody happens to look.',
          'Una verificación que falla en silencio es una línea de log, no una verificación. La diferencia se detecta y luego espera hasta que alguien mire por casualidad.',
        ),
        suggestion: t('Set `alertsTo` (a team or channel) and an `owner` who acts on it.', 'Define `alertsTo` (un equipo o canal) y un `owner` que actúe.'),
        subject: c.name,
        locations: [c.ref],
        snippet: snippet(`checks › ${c.id}`, 'alertsTo: <team or channel>\nowner: <team>'),
      }));
  },
};

export const unmonitoredCriticalFlow: Detector = {
  id: 'unmonitored-critical-flow',
  category: 'verification',
  summary: {
    en: 'A critical flow (money, critical components) has no monitor, alert or reconciliation watching it.',
    es: 'Un flujo crítico (dinero, componentes críticos) no tiene monitoreo, alerta ni conciliación que lo vigile.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const flow of model.flows) {
      if (!isCriticalFlow(model, flow)) continue;
      const ids = [flow.id, ...flow.steps.map((s) => s.id), ...flow.steps.map((s) => `${flow.id}.${s.id}`), ...flow.steps.flatMap((s) => (s.effect ? [s.effect.id] : []))];
      const watching = checksFor(model, ...ids).filter((c) => c.kind === 'monitor' || c.kind === 'alert' || c.kind === 'reconciliation');
      const viaInvariants = model.invariants.some((inv) => ids.includes(inv.when ?? '') && model.checks.some((c) => c.verifies.includes(inv.id) || inv.checkedBy.includes(c.id)));
      if (watching.length > 0 || viaInvariants) continue;
      gaps.push({
        key: flow.id,
        category: 'verification',
        severity: 'medium',
        title: t(`If “${flow.name}” stops working, nothing notices`, `Si «${flow.name}» deja de funcionar, nada lo nota`),
        explanation: t(
          'The flow moves money or depends on critical components, but no monitor watches its success rate or volume. A silent failure is discovered through complaints or at month-end.',
          'El flujo mueve dinero o depende de componentes críticos, pero ningún monitoreo vigila su tasa de éxito o su volumen. Una falla silenciosa se descubre por reclamos o al cierre del mes.',
        ),
        suggestion: t('Add a monitor on completions vs. starts (or on volume drops) that alerts the flow owner.', 'Agrega un monitoreo de flujos completados contra iniciados (o de caídas de volumen) que avise al responsable del flujo.'),
        subject: flow.name,
        locations: [flow.ref],
        snippet: snippet('checks', `- id: monitor-${flow.id}\n  kind: monitor\n  verifies: [${flow.id}]\n  alertsTo: ${flow.owner ?? '<team>'}`),
      });
    }
    return gaps;
  },
};

export const VERIFICATION_DETECTORS: Detector[] = [unverifiedHandoff, unverifiedInvariant, silentCheck, unmonitoredCriticalFlow];
