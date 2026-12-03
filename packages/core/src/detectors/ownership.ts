// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Processes without an owner. */
import type { Detector, GapDraft, Handler, Severity } from '../types.js';
import { isCriticalFlow, snippet, subject } from './helpers.js';

export const flowWithoutOwner: Detector = {
  id: 'flow-without-owner',
  category: 'ownership',
  summary: {
    en: 'A flow has no owner: when it breaks, nobody is responsible for fixing it.',
    es: 'Un flujo no tiene responsable: cuando falla, nadie está a cargo de arreglarlo.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    return model.flows
      .filter((f) => !f.owner)
      .map<GapDraft>((flow) => ({
        key: flow.id,
        category: 'ownership',
        severity: isCriticalFlow(model, flow) ? 'high' : 'medium',
        title: t(`Nobody owns “${flow.name}”`, `Nadie es responsable de «${flow.name}»`),
        explanation: t(
          'When this process fails, whose phone rings? Without an owner, alerts go to a shared channel, everybody assumes someone else is on it, and the fix waits.',
          'Cuando este proceso falla, ¿a quién le suena el teléfono? Sin responsable, las alertas van a un canal compartido, todos suponen que otro se encarga y el arreglo espera.',
        ),
        suggestion: t('Set `owner:` to the team that answers for this flow end to end.', 'Define `owner:` con el equipo que responde por este flujo de punta a punta.'),
        subject: subject(flow),
        locations: [flow.ref],
        snippet: snippet(`flows › ${flow.id}`, 'owner: <team>'),
      }));
  },
};

export const componentWithoutOwner: Detector = {
  id: 'component-without-owner',
  category: 'ownership',
  summary: {
    en: 'A described component has no owner (critical and external ones matter most).',
    es: 'Un componente descrito no tiene responsable (importan más los críticos y los externos).',
  },
  detect(ctx) {
    const { model, t } = ctx;
    return model.components
      .filter((c) => c.declared && !c.owner && c.kind !== 'human')
      .map<GapDraft>((c) => {
        let severity: Severity = 'low';
        if (c.kind === 'external') severity = 'medium';
        if (c.critical) severity = 'high';
        return {
          key: c.id,
          category: 'ownership',
          severity,
          title: t(`Nobody owns “${c.name}”`, `Nadie es responsable de «${c.name}»`),
          explanation: c.kind === 'external'
            ? t(
                'Someone has to own the contract, the credentials, the quotas and the provider\'s status page. Otherwise a provider change or an expired key is discovered in production.',
                'Alguien tiene que hacerse cargo del contrato, las credenciales, las cuotas y la página de estado del proveedor. Si no, un cambio del proveedor o una clave vencida se descubre en producción.',
              )
            : t('Unowned components are the ones nobody upgrades, patches or watches.', 'Los componentes sin responsable son los que nadie actualiza, parcha ni vigila.'),
          suggestion: t('Set `owner:` on the component.', 'Define `owner:` en el componente.'),
          subject: c.name,
          locations: [c.ref],
          snippet: snippet(`components › ${c.id}`, 'owner: <team>'),
        };
      });
  },
};

export const escalationWithoutOwner: Detector = {
  id: 'escalation-without-owner',
  category: 'ownership',
  summary: {
    en: 'A failure is "escalated to a person", but nobody is named to receive it.',
    es: 'Una falla se "escala a una persona", pero no se nombra a nadie para recibirla.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const flow of model.flows) {
      if (flow.owner) continue;
      for (const step of flow.steps) {
        const found: Array<{ outcome: string; handler: Handler }> = [];
        for (const [outcome, handler] of Object.entries(step.on)) {
          for (let h: Handler | undefined = handler; h; h = h.then) {
            if (h.action === 'escalate' && !h.notify) found.push({ outcome, handler: h });
          }
        }
        if (found.length === 0) continue;
        const outcomes = found.map((f) => f.outcome);
        gaps.push({
          key: `${flow.id}/${step.id}`,
          category: 'ownership',
          severity: 'high',
          title: t(`“${step.action}” escalates to nobody`, `«${step.action}» escala a nadie`),
          explanation: t(
            `On ${outcomes.join(', ')} the design says "a person will handle it", but no person or team is named and the flow has no owner. In practice the case waits in a queue nobody reads.`,
            `Con ${outcomes.join(', ')} el diseño dice "una persona se encargará", pero no se nombra a ninguna persona ni equipo y el flujo no tiene responsable. En la práctica, el caso espera en una cola que nadie lee.`,
          ),
          suggestion: t('Name who receives it: `{ do: escalate, notify: <team> }`, or set the flow `owner`.', 'Indica quién lo recibe: `{ do: escalate, notify: <equipo> }`, o define el `owner` del flujo.'),
          subject: subject(flow, step),
          locations: found.map((f) => f.handler.ref),
          snippet: snippet(`${flow.id} › ${step.id}`, `on:\n${outcomes.map((o) => `  ${o}: { do: escalate, notify: <team> }`).join('\n')}`),
        });
      }
    }
    return gaps;
  },
};

export const unknownOwner: Detector = {
  id: 'unknown-owner',
  category: 'ownership',
  summary: {
    en: 'An owner is named that is not one of the declared teams (a typo, a reorganized or a dissolved team).',
    es: 'Se nombra un responsable que no está entre los equipos declarados (un error de tipeo, un equipo reorganizado o disuelto).',
  },
  detect(ctx) {
    const { model, t } = ctx;
    if (model.teams.length === 0) return [];
    const teams = new Set(model.teams);
    const owners: Array<{ owner: string; where: string; ref: GapDraft['locations'] }> = [];
    model.flows.forEach((f) => f.owner && owners.push({ owner: f.owner, where: f.name, ref: [f.ref] }));
    model.components.forEach((c) => c.owner && owners.push({ owner: c.owner, where: c.name, ref: [c.ref] }));
    model.checks.forEach((c) => {
      if (c.owner) owners.push({ owner: c.owner, where: c.name, ref: [c.ref] });
      if (c.alertsTo) owners.push({ owner: c.alertsTo, where: c.name, ref: [c.ref] });
    });
    model.flows.forEach((f) => f.steps.forEach((s) => Object.values(s.on).forEach((h) => h.notify && owners.push({ owner: h.notify, where: `${f.name} › ${s.action}`, ref: [h.ref] }))));
    const byOwner = new Map<string, typeof owners>();
    for (const o of owners) if (!teams.has(o.owner)) byOwner.set(o.owner, [...(byOwner.get(o.owner) ?? []), o]);
    return [...byOwner].map(([owner, uses]) => ({
      key: owner,
      category: 'ownership' as const,
      severity: 'low' as const,
      title: t(`“${owner}” is named as owner but is not a declared team`, `«${owner}» figura como responsable pero no es un equipo declarado`),
      explanation: t(
        `Used by ${uses.map((u) => u.where).join(', ')}. Alerts and escalations sent to a team that does not exist are never read.`,
        `Lo usan ${uses.map((u) => u.where).join(', ')}. Las alertas y escalamientos enviados a un equipo que no existe nunca se leen.`,
      ),
      suggestion: t('Fix the name or add the team under `teams:`.', 'Corrige el nombre o agrega el equipo en `teams:`.'),
      subject: owner,
      locations: uses.flatMap((u) => u.ref ?? []),
    }));
  },
};

export const OWNERSHIP_DETECTORS: Detector[] = [escalationWithoutOwner, flowWithoutOwner, componentWithoutOwner, unknownOwner];
