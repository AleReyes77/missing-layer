// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Situations the system has no defined answer for. */
import { isUncertainOutcome } from '../scenarios.js';
import type { Detector, GapDraft, Handler, Scenario, Severity } from '../types.js';
import { and, bump, effectById, effectLabels, firstBy, flowOf, isCriticalFlow, lastOf, outcomePhrase, pathText, quote, snippet, stepOf, subject } from './helpers.js';

const endsInRetry = (s: Scenario): boolean => lastOf(s).handler === 'retry';

export const unhandledOutcome: Detector = {
  id: 'unhandled-outcome',
  category: 'response',
  summary: {
    en: 'A step can end in an outcome (failure, timeout, rejection) for which the model defines no response.',
    es: 'Un paso puede terminar en un resultado (falla, sin respuesta, rechazo) para el que el modelo no define ninguna respuesta.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const open = ctx.scenarios.filter((s) => s.verdict === 'unhandled' && !endsInRetry(s));
    const groups = firstBy(open, (s) => `${s.flow}/${lastOf(s).step}/${lastOf(s).outcome}`, (s) => s.path.length);
    const gaps: GapDraft[] = [];
    for (const [key, scenario] of groups) {
      const flow = flowOf(model, scenario.flow);
      const last = lastOf(scenario);
      const step = stepOf(flow, last.step);
      if (!flow || !step) continue;
      const dangling = effectLabels(model, scenario.dangling);
      const money = scenario.dangling.some((id) => effectById(model, id)?.money);
      const previous = [...scenario.path].reverse().find((p) => p.happy && p !== last && stepOf(flow, p.step)?.effect);
      let severity: Severity = dangling.length > 0 ? 'high' : 'medium';
      if (money) severity = 'critical';
      else if (severity === 'medium' && isCriticalFlow(model, flow)) severity = bump(severity);
      const title = previous
        ? t(
            `No defined response when “${step.action}” ${outcomePhrase(ctx, last.outcome)} after “${previous.label}” succeeded`,
            `No hay respuesta definida cuando «${step.action}» ${outcomePhrase(ctx, last.outcome)} después de que «${previous.label}» salió bien`,
          )
        : t(`No defined response when “${step.action}” ${outcomePhrase(ctx, last.outcome)}`, `No hay respuesta definida cuando «${step.action}» ${outcomePhrase(ctx, last.outcome)}`);
      const halfDone = dangling.length > 0
        ? t(
            `At that moment ${and(ctx, dangling.map((d) => quote(ctx, d)))} already happened, and nothing undoes ${dangling.length > 1 ? 'them' : 'it'}.`,
            `En ese momento ${and(ctx, dangling.map((d) => quote(ctx, d)))} ya ${dangling.length > 1 ? 'ocurrieron y nada los deshace' : 'ocurrió y nada lo deshace'}.`,
          )
        : t('Nothing is half-done yet, but the user waits, the data keeps its state and nobody is told.', 'Todavía no queda nada a medias, pero el usuario espera, los datos quedan como estaban y nadie se entera.');
      const explanation = t(
        `Scenario: ${pathText(scenario)}. ${halfDone} This is not a bug in what was built — it is a situation nobody designed for. In production it shows up as silence: no error, no alert, an inconsistent record.`,
        `Escenario: ${pathText(scenario)}. ${halfDone} No es un error en lo que se construyó: es una situación que nadie diseñó. En producción se ve como silencio: sin error, sin alerta, con un registro inconsistente.`,
      );
      const undoable = scenario.dangling.map((id) => effectById(model, id)).filter((e) => e?.undo).map((e) => e?.undo as string);
      let suggestion: string;
      let body: string;
      if (dangling.length > 0 && undoable.length === dangling.length) {
        suggestion = t(
          `Add \`on.${last.outcome}: compensate\` to “${step.action}”. The compensation would run: ${and(ctx, undoable)}.`,
          `Agrega \`on.${last.outcome}: compensate\` a «${step.action}». La compensación ejecutaría: ${and(ctx, undoable)}.`,
        );
        body = `on:\n  ${last.outcome}: compensate`;
      } else if (dangling.length > 0) {
        suggestion = t(
          `Decide how to undo ${and(ctx, dangling.map((d) => quote(ctx, d)))} (\`effect.undo\`) and add \`on.${last.outcome}: compensate\` — or hand the case to a person with \`{ do: escalate, notify: <team> }\`.`,
          `Define cómo deshacer ${and(ctx, dangling.map((d) => quote(ctx, d)))} (\`effect.undo\`) y agrega \`on.${last.outcome}: compensate\`, o pasa el caso a una persona con \`{ do: escalate, notify: <equipo> }\`.`,
        );
        body = `on:\n  ${last.outcome}: { do: escalate, notify: ${flow.owner ?? 'ops'} }`;
      } else {
        suggestion = t(
          `Choose the answer: \`retry\` (only if the step is idempotent), \`{ do: end, set: <failure state> }\`, or \`escalate\` to a person.`,
          `Elige la respuesta: \`retry\` (solo si el paso es idempotente), \`{ do: end, set: <estado de falla> }\` o \`escalate\` a una persona.`,
        );
        body = flow.entity ? `on:\n  ${last.outcome}: { do: end, set: <failure-state> }` : `on:\n  ${last.outcome}: abort`;
      }
      gaps.push({
        key,
        category: 'response',
        severity,
        title,
        explanation,
        suggestion,
        subject: subject(flow, step),
        evidence: [
          t(`Outcomes of this step: ${step.outcomes.join(', ')}`, `Resultados de este paso: ${step.outcomes.join(', ')}`),
          t(`Handled: ${Object.keys(step.on).join(', ') || 'none'}`, `Con respuesta: ${Object.keys(step.on).join(', ') || 'ninguno'}`),
        ],
        locations: [step.ref],
        scenario,
        snippet: snippet(`${flow.id} › ${step.id}`, body),
      });
    }
    return gaps;
  },
};

export const retryWithoutExit: Detector = {
  id: 'retry-without-exit',
  category: 'response',
  summary: {
    en: 'A step retries, but nothing says what happens when the retries run out (or they never run out).',
    es: 'Un paso reintenta, pero nada dice qué pasa cuando se agotan los reintentos (o nunca se agotan).',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const items = ctx.scenarios.filter((s) => (s.verdict === 'unhandled' || s.verdict === 'unbounded') && endsInRetry(s));
    const groups = firstBy(items, (s) => `${s.flow}/${lastOf(s).step}/${lastOf(s).outcome}`, (s) => s.path.length);
    const gaps: GapDraft[] = [];
    for (const [key, scenario] of groups) {
      const flow = flowOf(model, scenario.flow);
      const last = lastOf(scenario);
      const step = stepOf(flow, last.step);
      if (!flow || !step) continue;
      const unbounded = scenario.verdict === 'unbounded';
      gaps.push({
        key,
        category: 'response',
        severity: unbounded || scenario.dangling.length > 0 ? 'high' : 'medium',
        title: unbounded
          ? t(`“${step.action}” retries forever when it ${outcomePhrase(ctx, last.outcome)}`, `«${step.action}» reintenta para siempre cuando ${outcomePhrase(ctx, last.outcome)}`)
          : t(`Nothing is defined after “${step.action}” runs out of retries`, `No hay nada definido cuando «${step.action}» agota sus reintentos`),
        explanation: unbounded
          ? t(
              'The retry has no limit. During an outage every pending case keeps retrying, piling load on the system that is already down, and the case never reaches a final state.',
              'El reintento no tiene límite. Durante una caída, cada caso pendiente sigue reintentando, cargando más al sistema que ya está caído, y el caso nunca llega a un estado final.',
            )
          : t(
              `Retrying covers short glitches. A longer outage exhausts the attempts and the scenario ${pathText(scenario)} ends without an answer.`,
              `Reintentar cubre fallas cortas. Una caída más larga agota los intentos y el escenario ${pathText(scenario)} termina sin respuesta.`,
            ),
        suggestion: t(
          'Give the retry a limit and an exit: `{ do: retry, max: 3, then: compensate }` (or `then: escalate`).',
          'Dale al reintento un límite y una salida: `{ do: retry, max: 3, then: compensate }` (o `then: escalate`).',
        ),
        subject: subject(flow, step),
        evidence: [],
        locations: [step.on[last.outcome]?.ref ?? step.on['otherwise']?.ref ?? step.ref],
        scenario,
        snippet: snippet(`${flow.id} › ${step.id}`, `on:\n  ${last.outcome}: { do: retry, max: 3, then: escalate }`),
      });
    }
    return gaps;
  },
};

export const endlessLoop: Detector = {
  id: 'endless-loop',
  category: 'response',
  summary: {
    en: 'A `goto` sends the flow back to an earlier step with no limit, so it can loop forever.',
    es: 'Un `goto` devuelve el flujo a un paso anterior sin límite, así que puede quedar en un ciclo infinito.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const loops = ctx.scenarios.filter((s) => s.verdict === 'unbounded' && !endsInRetry(s));
    const groups = firstBy(loops, (s) => s.flow, (s) => s.path.length);
    const gaps: GapDraft[] = [];
    for (const [key, scenario] of groups) {
      const flow = flowOf(model, scenario.flow);
      if (!flow) continue;
      const jump = scenario.path.find((p) => p.handler === 'goto');
      const step = stepOf(flow, jump?.step);
      gaps.push({
        key,
        category: 'response',
        severity: 'medium',
        title: t(`“${flow.name}” can loop forever`, `«${flow.name}» puede quedar en un ciclo infinito`),
        explanation: t(
          `Scenario: ${pathText(scenario)}. A jump back to an earlier step has no counter, so the same failure can repeat endlessly.`,
          `Escenario: ${pathText(scenario)}. Un salto a un paso anterior no lleva contador, así que la misma falla puede repetirse sin fin.`,
        ),
        suggestion: t('Limit the loop (count attempts in the entity) and define what happens after the last one.', 'Limita el ciclo (cuenta los intentos en la entidad) y define qué pasa después del último.'),
        subject: subject(flow, step),
        locations: [step?.ref ?? flow.ref],
        scenario,
      });
    }
    return gaps;
  },
};

function handlersOf(on: Record<string, Handler>, outcome: string): Handler[] {
  const out: Handler[] = [];
  for (let h: Handler | undefined = on[outcome] ?? on['otherwise']; h; h = h.then) out.push(h);
  return out;
}

export const ambiguousTimeout: Detector = {
  id: 'ambiguous-timeout',
  category: 'response',
  summary: {
    en: 'A timeout is handled as a failure although the side effect may have happened (the charge may have gone through).',
    es: 'Un "sin respuesta" se trata como falla aunque el efecto pudo ocurrir (el cobro pudo pasar).',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const flow of model.flows) {
      for (const step of flow.steps) {
        if (!step.effect) continue;
        for (const outcome of step.outcomes.filter(isUncertainOutcome)) {
          const chain = handlersOf(step.on, outcome);
          if (chain.length === 0) continue; // reported as unhandled-outcome
          const first = chain[0] as Handler;
          const final = chain[chain.length - 1] as Handler;
          // Retrying a non-idempotent step is reported as retry-without-idempotency; an endless retry as retry-without-exit.
          if (first.action === 'retry' && !step.idempotent) continue;
          if (['escalate', 'retry', 'ignore', 'continue', 'goto'].includes(final.action)) continue;
          const effect = step.effect;
          const severity: Severity = effect.money ? 'high' : 'medium';
          const compensating = final.action === 'compensate';
          gaps.push({
            key: `${flow.id}/${step.id}/${outcome}`,
            category: 'response',
            severity,
            title: t(
              `A timeout of “${step.action}” is treated as certain, but “${effect.label}” may have happened`,
              `Cuando «${step.action}» no responde se da por seguro el resultado, pero «${effect.label}» pudo haber ocurrido`,
            ),
            explanation: compensating
              ? t(
                  `On “${outcome}” the flow compensates. Nobody knows whether “${effect.label}” happened: the undo may run for something that never happened, or the real effect may stay in place if the provider completes it later.`,
                  `Con «${outcome}» el flujo compensa. Nadie sabe si «${effect.label}» ocurrió: puede deshacerse algo que nunca pasó, o el efecto real puede quedar en pie si el proveedor lo completa después.`,
                )
              : t(
                  `On “${outcome}” the flow ends with “${final.action}”${first !== final ? ' after retrying' : ''}. A timeout only means the answer did not arrive in time: “${effect.label}” may have happened anyway, and the system now believes it did not.`,
                  `Con «${outcome}» el flujo termina con «${final.action}»${first !== final ? ' después de reintentar' : ''}. Un "sin respuesta" solo significa que la respuesta no llegó a tiempo: «${effect.label}» pudo ocurrir igual, y el sistema ahora cree que no.`,
                ),
            suggestion: t(
              'Send an idempotency key, mark the step `idempotent: true` and on timeout ask the provider for the real status (or retry with the same key) before deciding.',
              'Envía una clave de idempotencia, marca el paso `idempotent: true` y, ante un "sin respuesta", consulta al proveedor el estado real (o reintenta con la misma clave) antes de decidir.',
            ),
            subject: subject(flow, step),
            locations: [final.ref],
            snippet: snippet(`${flow.id} › ${step.id}`, `idempotent: true\non:\n  ${outcome}: { do: retry, max: 3, then: escalate }`),
          });
        }
      }
    }
    return gaps;
  },
};

export const RESPONSE_DETECTORS: Detector[] = [unhandledOutcome, retryWithoutExit, endlessLoop, ambiguousTimeout];
