// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** States without transitions: unreachable states, dead ends, traps, unbounded waits, missing final states. */
import { flowStart } from '../model.js';
import { isUncertainOutcome } from '../scenarios.js';
import type { DetectorContext, Detector, Entity, GapDraft, Transition } from '../types.js';
import { and, firstBy, flowOf, lastOf, pathText, quote, snippet, stepOf, subject } from './helpers.js';

interface Exit {
  to?: string;
  external: boolean;
  timeout: boolean;
}

/** Every way out of each state: declared transitions, transitions the flows perform, flows that start there. */
function exitsOf(ctx: DetectorContext, entity: Entity): Map<string, Exit[]> {
  const exits = new Map<string, Exit[]>(entity.states.map((s) => [s, []]));
  const add = (from: string, exit: Exit): void => {
    exits.get(from)?.push(exit);
  };
  for (const tr of entity.transitions) add(tr.from, { to: tr.to, external: tr.external, timeout: tr.timeout });
  for (const tr of ctx.derivedTransitions.get(entity.id) ?? []) {
    const [flowId, stepId] = (tr.on ?? '').split('.');
    const step = stepOf(flowOf(ctx.model, flowId ?? ''), stepId);
    const external = step?.kind === 'wait' || step?.kind === 'human';
    const timeout = !!step && step.outcomes.some((o) => isUncertainOutcome(o) && (step.on[o] ?? step.on['otherwise']));
    add(tr.from, { to: tr.to, external, timeout });
  }
  for (const flow of ctx.model.flows) {
    if (flow.entity !== entity.id) continue;
    const start = flowStart(ctx.model, flow);
    if (!start || start === entity.initial) continue;
    const first = flow.steps[0];
    const external = first?.kind === 'wait' || first?.kind === 'human';
    const timeout = !!first && first.outcomes.some((o) => isUncertainOutcome(o) && (first.on[o] ?? first.on['otherwise']));
    add(start, { external, timeout });
  }
  return exits;
}

function allTransitions(ctx: DetectorContext, entity: Entity): Transition[] {
  return [...entity.transitions, ...(ctx.derivedTransitions.get(entity.id) ?? [])];
}

function reachable(ctx: DetectorContext, entity: Entity): Set<string> {
  const seen = new Set<string>();
  const starts = [entity.initial, ...ctx.model.flows.filter((f) => f.entity === entity.id).map((f) => f.start)].filter((s): s is string => !!s);
  const queue = [...new Set(starts)];
  const edges = allTransitions(ctx, entity);
  while (queue.length > 0) {
    const s = queue.shift() as string;
    if (seen.has(s)) continue;
    seen.add(s);
    for (const tr of edges) if (tr.from === s && !seen.has(tr.to)) queue.push(tr.to);
  }
  return seen;
}

export const unreachableState: Detector = {
  id: 'unreachable-state',
  category: 'state',
  summary: {
    en: 'A declared state that no transition and no flow can ever reach.',
    es: 'Un estado declarado al que ninguna transición ni flujo puede llegar nunca.',
  },
  detect(ctx) {
    const { t } = ctx;
    const gaps: GapDraft[] = [];
    for (const entity of ctx.model.entities) {
      if (!entity.initial) continue;
      const seen = reachable(ctx, entity);
      for (const state of entity.states) {
        if (seen.has(state)) continue;
        const terminal = entity.terminal.includes(state);
        gaps.push({
          key: `${entity.id}/${state}`,
          category: 'state',
          severity: terminal ? 'medium' : 'low',
          title: t(`Nothing can ever put “${entity.name}” in “${state}”`, `Nada puede llevar «${entity.name}» al estado «${state}»`),
          explanation: terminal
            ? t(`“${state}” is a way for “${entity.name}” to end, but no transition leads there: that ending was imagined and never built.`, `«${state}» es una forma de terminar de «${entity.name}», pero ninguna transición lleva ahí: ese final se imaginó y nunca se construyó.`)
            : t(`The state exists in the model, but no transition and no flow leads to it. Either a process is missing or the state is obsolete.`, `El estado existe en el modelo, pero ninguna transición ni flujo lleva a él. O falta un proceso o el estado sobra.`),
          suggestion: t(`Add the flow or transition that reaches “${state}”, or remove the state.`, `Agrega el flujo o la transición que llega a «${state}», o elimina el estado.`),
          subject: `${entity.name} › ${state}`,
          locations: [entity.ref],
        });
      }
    }
    return gaps;
  },
};

export const deadEndState: Detector = {
  id: 'dead-end-state',
  category: 'state',
  summary: {
    en: 'A non-final state with no way out: whatever enters it stays there forever.',
    es: 'Un estado no final sin salida: lo que entra ahí se queda para siempre.',
  },
  detect(ctx) {
    const { t } = ctx;
    const gaps: GapDraft[] = [];
    for (const entity of ctx.model.entities) {
      if (entity.terminal.length === 0) continue; // reported as missing-terminal
      const exits = exitsOf(ctx, entity);
      const seen = entity.initial ? reachable(ctx, entity) : new Set(entity.states);
      const reachedByFlows = new Set(ctx.scenarios.map((s) => (flowOf(ctx.model, s.flow)?.entity === entity.id ? s.endState : undefined)).filter((s): s is string => !!s));
      for (const state of entity.states) {
        if (entity.terminal.includes(state) || !seen.has(state)) continue;
        if ((exits.get(state) ?? []).length > 0) continue;
        gaps.push({
          key: `${entity.id}/${state}`,
          category: 'state',
          severity: reachedByFlows.has(state) ? 'high' : 'medium',
          title: t(`“${entity.name}” reaches “${state}” and nothing ever moves it on`, `«${entity.name}» llega a «${state}» y nada lo mueve de ahí`),
          explanation: t(
            `“${state}” is not a final state, yet no transition, flow or timer leaves it. Every ${entity.name} that gets there piles up: nobody finishes it, nobody is told.`,
            `«${state}» no es un estado final, pero ninguna transición, flujo ni temporizador sale de él. Cada ${entity.name} que llega ahí se acumula: nadie lo termina y nadie se entera.`,
          ),
          suggestion: t(
            `Add the process that continues from “${state}” (a flow with \`start: ${state}\`), a timeout transition, or mark it \`terminal\` if it really is an end.`,
            `Agrega el proceso que continúa desde «${state}» (un flujo con \`start: ${state}\`), una transición por tiempo, o márcalo como \`terminal\` si de verdad es un final.`,
          ),
          subject: `${entity.name} › ${state}`,
          locations: [entity.ref],
          snippet: snippet(`entities › ${entity.id} › transitions`, `- { from: ${state}, to: <next state>, on: <event> }\n- { from: ${state}, to: <expired state>, timeout: true }`),
        });
      }
    }
    return gaps;
  },
};

export const noWayOut: Detector = {
  id: 'no-way-out',
  category: 'state',
  summary: {
    en: 'A group of states that can move between each other but can never reach a final state.',
    es: 'Un grupo de estados que se mueven entre sí pero nunca pueden llegar a un estado final.',
  },
  detect(ctx) {
    const { t } = ctx;
    const gaps: GapDraft[] = [];
    for (const entity of ctx.model.entities) {
      if (entity.terminal.length === 0 || !entity.initial) continue;
      const edges = allTransitions(ctx, entity);
      const exits = exitsOf(ctx, entity);
      const seen = reachable(ctx, entity);
      // States that can reach a terminal state (reverse search).
      const good = new Set(entity.terminal);
      let changed = true;
      while (changed) {
        changed = false;
        for (const tr of edges) {
          if (good.has(tr.to) && !good.has(tr.from)) {
            good.add(tr.from);
            changed = true;
          }
        }
        // A state left by a flow starting there may lead anywhere that flow sets.
        for (const flow of ctx.model.flows) {
          if (flow.entity !== entity.id || !flow.start || good.has(flow.start)) continue;
          const sets = flow.steps.flatMap((s) => [s.set, ...Object.values(s.on).map((h) => h.set)]).filter((x): x is string => !!x);
          if (sets.some((x) => good.has(x))) {
            good.add(flow.start);
            changed = true;
          }
        }
      }
      const trapped = entity.states.filter((s) => seen.has(s) && !good.has(s) && (exits.get(s) ?? []).length > 0);
      if (trapped.length === 0) continue;
      gaps.push({
        key: `${entity.id}/${trapped.join('+')}`,
        category: 'state',
        severity: 'medium',
        title: t(`From ${and(ctx, trapped.map((s) => quote(ctx, s)))}, “${entity.name}” can never finish`, `Desde ${and(ctx, trapped.map((s) => quote(ctx, s)))}, «${entity.name}» nunca puede terminar`),
        explanation: t(
          `These states have transitions, but every path out of them comes back without reaching ${and(ctx, entity.terminal.map((s) => quote(ctx, s)))}. The record keeps moving and never closes.`,
          `Estos estados tienen transiciones, pero todo camino que sale de ellos regresa sin llegar a ${and(ctx, entity.terminal.map((s) => quote(ctx, s)))}. El registro se mueve pero nunca se cierra.`,
        ),
        suggestion: t('Add the transition that leads to a final state (completion, cancellation or expiry).', 'Agrega la transición que lleva a un estado final (completado, cancelado o vencido).'),
        subject: `${entity.name} › ${trapped.join(', ')}`,
        locations: [entity.ref],
      });
    }
    return gaps;
  },
};

export const missingTerminal: Detector = {
  id: 'missing-terminal',
  category: 'state',
  summary: {
    en: 'An entity with states but no final state: there is no definition of "done".',
    es: 'Una entidad con estados pero sin estado final: no existe una definición de "terminado".',
  },
  detect(ctx) {
    const { t } = ctx;
    return ctx.model.entities
      .filter((e) => e.states.length > 1 && e.terminal.length === 0)
      .map((entity) => ({
        key: entity.id,
        category: 'state' as const,
        severity: 'medium' as const,
        title: t(`“${entity.name}” has no final state`, `«${entity.name}» no tiene estado final`),
        explanation: t(
          'Without final states nobody can tell a finished record from a forgotten one, and stuck records cannot be detected.',
          'Sin estados finales nadie puede distinguir un registro terminado de uno olvidado, y no se pueden detectar los atascados.',
        ),
        suggestion: t('List the states where the life of the entity ends in `terminal:` (completed, cancelled, expired…).', 'Indica en `terminal:` los estados donde termina la vida de la entidad (completado, cancelado, vencido…).'),
        subject: entity.name,
        locations: [entity.ref],
        snippet: snippet(`entities › ${entity.id}`, `terminal: [${entity.states.slice(-2).join(', ')}]`),
      }));
  },
};

export const unboundedWait: Detector = {
  id: 'unbounded-wait',
  category: 'state',
  summary: {
    en: 'A state that only something outside the system (a person, a carrier, a webhook) can end, with no timeout.',
    es: 'Un estado que solo algo externo al sistema (una persona, un transportista, un webhook) puede terminar, sin tiempo límite.',
  },
  detect(ctx) {
    const { t } = ctx;
    const gaps: GapDraft[] = [];
    for (const entity of ctx.model.entities) {
      const exits = exitsOf(ctx, entity);
      for (const state of entity.states) {
        if (entity.terminal.includes(state)) continue;
        const out = exits.get(state) ?? [];
        if (out.length === 0 || !out.every((e) => e.external) || out.some((e) => e.timeout)) continue;
        gaps.push({
          key: `${entity.id}/${state}`,
          category: 'state',
          severity: 'medium',
          title: t(`“${entity.name}” can wait in “${state}” forever`, `«${entity.name}» puede esperar en «${state}» para siempre`),
          explanation: t(
            `Only an outside event moves it out of “${state}”. If that event never comes (the customer leaves, the webhook is lost, the carrier never scans), the record waits forever and nobody notices.`,
            `Solo un evento externo lo saca de «${state}». Si ese evento nunca llega (el cliente se va, se pierde el webhook, el transportista nunca escanea), el registro espera para siempre y nadie lo nota.`,
          ),
          suggestion: t(`Add a timeout transition out of “${state}” (expire, remind, escalate).`, `Agrega una transición por tiempo que salga de «${state}» (vencer, recordar, escalar).`),
          subject: `${entity.name} › ${state}`,
          locations: [entity.ref],
          snippet: snippet(`entities › ${entity.id} › transitions`, `- { from: ${state}, to: <expired>, timeout: true }`),
        });
      }
    }
    return gaps;
  },
};

export const stuckAfterFailure: Detector = {
  id: 'stuck-after-failure',
  category: 'state',
  summary: {
    en: 'A failure path ends the flow but leaves the entity in an in-between state that nothing moves out of.',
    es: 'Un camino de falla termina el flujo pero deja la entidad en un estado intermedio del que nada la saca.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    // A failure that ends the flow, or a failure that is ignored and lets the flow finish, leaving a state behind.
    // A pure happy path that ends in a dead end is reported by dead-end-state.
    const items = ctx.scenarios.filter((s) => s.verdict === 'stuck' && (s.ending === 'failed' || s.path.some((p) => !p.happy)));
    const groups = firstBy(items, (s) => `${s.flow}/${s.endState ?? ''}`, (s) => s.path.length);
    const gaps: GapDraft[] = [];
    for (const [key, scenario] of groups) {
      const flow = flowOf(model, scenario.flow);
      if (!flow) continue;
      const entity = model.entities.find((e) => e.id === flow.entity);
      const failed = [...scenario.path].reverse().find((p) => !p.happy) ?? lastOf(scenario);
      const last = scenario.ending === 'failed' ? lastOf(scenario) : failed;
      const step = stepOf(flow, last.step);
      const state = scenario.endState ?? '?';
      const ignored = scenario.ending !== 'failed';
      const entityName = entity?.name ?? flow.entity ?? '';
      gaps.push({
        key,
        category: 'state',
        severity: 'high',
        title: ignored
          ? t(`When “${last.label}” ${last.outcome} is ignored, “${entityName}” stays in “${state}” forever`, `Cuando se ignora «${last.label}» (${last.outcome}), «${entityName}» queda en «${state}» para siempre`)
          : t(`When “${flow.name}” fails, “${entityName}” stays in “${state}” forever`, `Cuando «${flow.name}» falla, «${entityName}» queda en «${state}» para siempre`),
        explanation: ignored
          ? t(
              `Scenario: ${pathText(scenario)}. The flow carries on as if nothing happened, but the step that would have moved the state never ran: the record stays in “${state}” and nothing else moves it on.`,
              `Escenario: ${pathText(scenario)}. El flujo sigue como si nada, pero el paso que movía el estado nunca se ejecutó: el registro queda en «${state}» y nada más lo mueve.`,
            )
          : t(
              `Scenario: ${pathText(scenario)}. The failure is handled, but nobody changes the state: the record still says “${state}”, which looks like work in progress, and only this flow could move it on.`,
              `Escenario: ${pathText(scenario)}. La falla se maneja, pero nadie cambia el estado: el registro sigue diciendo «${state}», que parece trabajo en curso, y solo este flujo podía moverlo.`,
            ),
        suggestion: t(
          `Set a failure state in the handler (\`{ do: ${last.handler ?? 'abort'}, set: <failed state> }\`) or add a timeout transition that cleans up stale “${state}” records.`,
          `Define un estado de falla en la respuesta (\`{ do: ${last.handler ?? 'abort'}, set: <estado de falla> }\`) o agrega una transición por tiempo que limpie los registros viejos en «${state}».`,
        ),
        subject: subject(flow, step),
        locations: [step?.on[last.outcome]?.ref ?? step?.ref ?? flow.ref],
        scenario,
      });
    }
    return gaps;
  },
};

export const STATE_DETECTORS: Detector[] = [stuckAfterFailure, deadEndState, unboundedWait, noWayOut, unreachableState, missingTerminal];
