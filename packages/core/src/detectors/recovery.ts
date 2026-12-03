// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Failures and dependencies without a recovery mechanism. */
import type { Detector, Effect, GapDraft, Handler, Scenario, Severity } from '../types.js';
import { and, componentOf, effectById, firstBy, flowOf, lastOf, outcomePhrase, pathText, quote, snippet, stepOf, subject } from './helpers.js';

export const missingCompensation: Detector = {
  id: 'missing-compensation',
  category: 'recovery',
  summary: {
    en: 'A flow stops after a failure while earlier side effects (money charged, stock reserved) stay done and nothing undoes them.',
    es: 'Un flujo se detiene tras una falla mientras efectos anteriores (dinero cobrado, stock reservado) quedan hechos y nada los deshace.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const items = ctx.scenarios.filter((s) => s.verdict === 'inconsistent');
    const groups = firstBy(items, (s) => `${s.flow}/${lastOf(s).step}/${lastOf(s).outcome}`, (s) => s.path.length);
    const gaps: GapDraft[] = [];
    for (const [key, scenario] of groups) {
      const flow = flowOf(model, scenario.flow);
      const last = lastOf(scenario);
      const step = stepOf(flow, last.step);
      if (!flow || !step) continue;
      // Irreversible effects without a corrective action are reported by irreversible-before-risk.
      const effects = scenario.dangling.map((id) => effectById(model, id)).filter((e): e is Effect => !!e && !(e.irreversible && !e.undo));
      if (effects.length === 0) continue;
      const money = effects.some((e) => e.money);
      const labels = effects.map((e) => quote(ctx, e.label));
      const handler = step.on[last.outcome] ?? step.on['otherwise'];
      const compensated = handler?.action === 'compensate' || handler?.then?.action === 'compensate';
      const missingUndo = effects.filter((e) => !e.undo);
      const many = effects.length > 1;
      gaps.push({
        key,
        category: 'recovery',
        severity: money ? 'critical' : 'high',
        title: compensated
          ? t(`The compensation after “${step.action}” cannot undo ${and(ctx, labels)}`, `La compensación tras «${step.action}» no puede deshacer ${and(ctx, labels)}`)
          : t(
              `When “${step.action}” ${outcomePhrase(ctx, last.outcome)}, ${and(ctx, labels)} ${many ? 'stay' : 'stays'} done`,
              `Cuando «${step.action}» ${outcomePhrase(ctx, last.outcome)}, ${and(ctx, labels)} ${many ? 'quedan hechos' : 'queda hecho'}`,
            ),
        explanation: t(
          `Scenario: ${pathText(scenario)}. The flow ends there (${last.handler ?? 'no handler'}), but ${and(ctx, labels)} already happened and ${many ? 'are' : 'is'} never undone. ${money ? 'The customer pays for something they will not get. ' : ''}Each system believes it did its part; the inconsistency only appears when someone complains.`,
          `Escenario: ${pathText(scenario)}. El flujo termina ahí (${last.handler ?? 'sin respuesta'}), pero ${and(ctx, labels)} ya ${many ? 'ocurrieron y nunca se deshacen' : 'ocurrió y nunca se deshace'}. ${money ? 'El cliente paga por algo que no va a recibir. ' : ''}Cada sistema cree que hizo su parte; la inconsistencia solo aparece cuando alguien reclama.`,
        ),
        suggestion: missingUndo.length > 0
          ? t(
              `Define the undo of ${and(ctx, missingUndo.map((e) => quote(ctx, e.label)))} (\`effect.undo\`, e.g. “Refund payment”) and use \`compensate\` on this outcome.`,
              `Define cómo se deshace ${and(ctx, missingUndo.map((e) => quote(ctx, e.label)))} (\`effect.undo\`, p. ej. «Reembolsar pago») y usa \`compensate\` en este resultado.`,
            )
          : t(
              `Use \`compensate\` instead of “${last.handler}” so ${and(ctx, effects.map((e) => quote(ctx, e.undo as string)))} ${many ? 'run' : 'runs'}.`,
              `Usa \`compensate\` en lugar de «${last.handler}» para que se ${many ? 'ejecuten' : 'ejecute'} ${and(ctx, effects.map((e) => quote(ctx, e.undo as string)))}.`,
            ),
        subject: subject(flow, step),
        evidence: effects.map((e) => t(`${e.label}: ${e.undo ? `undo “${e.undo}”` : 'no undo defined'}`, `${e.label}: ${e.undo ? `se deshace con «${e.undo}»` : 'sin forma de deshacerse'}`)),
        locations: [handler?.ref ?? step.ref, ...effects.map((e) => model.flows.flatMap((f) => f.steps).find((s) => s.effect === e)?.ref).filter((r) => r !== undefined)],
        scenario,
        snippet: missingUndo.length > 0
          ? snippet(t('on the step that produces the effect', 'en el paso que produce el efecto'), `effect:\n  id: ${missingUndo[0]?.id}\n  undo: <how to undo it>`)
          : snippet(`${flow.id} › ${step.id}`, `on:\n  ${last.outcome}: compensate`),
      });
    }
    return gaps;
  },
};

function retries(on: Record<string, Handler>): boolean {
  return Object.values(on).some((h) => {
    for (let x: Handler | undefined = h; x; x = x.then) if (x.action === 'retry') return true;
    return false;
  });
}

export const retryWithoutIdempotency: Detector = {
  id: 'retry-without-idempotency',
  category: 'recovery',
  summary: {
    en: 'A step with a side effect is retried but is not idempotent, so a retry can repeat the effect (charge twice, ship twice).',
    es: 'Un paso con efecto se reintenta sin ser idempotente, así que un reintento puede repetir el efecto (cobrar dos veces, enviar dos veces).',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const flow of model.flows) {
      for (const step of flow.steps) {
        if (!step.effect || step.idempotent || (!step.retry && !retries(step.on))) continue;
        const e = step.effect;
        gaps.push({
          key: `${flow.id}/${step.id}`,
          category: 'recovery',
          severity: e.money ? 'critical' : 'high',
          title: t(`Retrying “${step.action}” can repeat “${e.label}”`, `Reintentar «${step.action}» puede repetir «${e.label}»`),
          explanation: t(
            `The step is retried, but nothing guarantees that doing it twice has the same result as doing it once. A request that succeeded but whose answer was lost will run again${e.money ? ' — and charge the customer twice' : ''}.`,
            `El paso se reintenta, pero nada garantiza que hacerlo dos veces dé lo mismo que hacerlo una. Una solicitud que salió bien pero cuya respuesta se perdió se ejecutará otra vez${e.money ? ', y se le cobrará dos veces al cliente' : ''}.`,
          ),
          suggestion: t(
            'Send an idempotency key (for example the order id) so the receiver ignores repeats, then mark the step `idempotent: true`.',
            'Envía una clave de idempotencia (por ejemplo, el id del pedido) para que el receptor ignore las repeticiones y marca el paso `idempotent: true`.',
          ),
          subject: subject(flow, step),
          locations: [step.ref],
          snippet: snippet(`${flow.id} › ${step.id}`, 'idempotent: true   # idempotency key = order id'),
        });
      }
    }
    return gaps;
  },
};

export const dependencyWithoutTimeout: Detector = {
  id: 'dependency-without-timeout',
  category: 'recovery',
  summary: {
    en: 'A synchronous call to another component has no timeout, so one slow dependency can hang the caller.',
    es: 'Una llamada síncrona a otro componente no tiene tiempo límite, así que una dependencia lenta puede colgar a quien la llama.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const dep of model.dependencies) {
      if (dep.mode !== 'sync' || dep.timeout) continue;
      const target = componentOf(model, dep.to);
      if (target?.kind === 'human' || target?.kind === 'ui') continue;
      const risky = target?.kind === 'external' || target?.critical === true;
      const from = componentOf(model, dep.from)?.name ?? dep.from;
      const to = target?.name ?? dep.to;
      gaps.push({
        key: `${dep.from}->${dep.to}`,
        category: 'recovery',
        severity: risky ? 'high' : 'medium',
        title: t(`“${from}” waits for “${to}” with no time limit`, `«${from}» espera a «${to}» sin tiempo límite`),
        explanation: t(
          `When “${to}” slows down, every request in “${from}” waits with it, threads and connections run out, and the slowness spreads to everything that depends on “${from}”.${dep.declared ? '' : ` (Dependency inferred from flow ${dep.usedBy.join(', ')}.)`}`,
          `Cuando «${to}» se pone lento, cada solicitud de «${from}» espera con él, se agotan hilos y conexiones, y la lentitud se contagia a todo lo que depende de «${from}».${dep.declared ? '' : ` (Dependencia deducida del flujo ${dep.usedBy.join(', ')}.)`}`,
        ),
        suggestion: t('Set an explicit timeout below the caller\'s own deadline, and handle the `timeout` outcome in the flow.', 'Define un tiempo límite explícito, menor que el plazo de quien llama, y maneja el resultado `timeout` en el flujo.'),
        subject: `${from} → ${to}`,
        locations: [dep.ref],
        inferred: !dep.declared,
        snippet: snippet('dependencies', `- from: ${dep.from}\n  to: ${dep.to}\n  timeout: 5s`),
      });
    }
    return gaps;
  },
};

export const dependencyWithoutFallback: Detector = {
  id: 'dependency-without-fallback',
  category: 'recovery',
  summary: {
    en: 'A synchronous dependency on an external or critical component has no retry, fallback or circuit breaker.',
    es: 'Una dependencia síncrona de un componente externo o crítico no tiene reintento, plan B ni cortacircuitos.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const dep of model.dependencies) {
      const target = componentOf(model, dep.to);
      if (dep.mode !== 'sync' || !target || (target.kind !== 'external' && !target.critical)) continue;
      if (dep.retry || dep.fallback || dep.circuitBreaker) continue;
      const from = componentOf(model, dep.from)?.name ?? dep.from;
      gaps.push({
        key: `${dep.from}->${dep.to}`,
        category: 'recovery',
        severity: target.critical ? 'high' : 'medium',
        title: t(`If “${target.name}” goes down, “${from}” has no plan B`, `Si «${target.name}» se cae, «${from}» no tiene plan B`),
        explanation: t(
          `Every call to “${target.name}” is a single attempt. A short outage fails every request in flight; a long one keeps hammering a service that is already down.`,
          `Cada llamada a «${target.name}» es un solo intento. Una caída corta hace fallar todas las solicitudes en curso; una larga sigue golpeando a un servicio que ya está caído.`,
        ),
        suggestion: t(
          'Add a bounded retry with backoff for short glitches and a circuit breaker or fallback (queue the request, use a secondary provider, degrade the feature) for long outages.',
          'Agrega un reintento acotado con espera creciente para fallas cortas y un cortacircuitos o plan B (encolar la solicitud, proveedor secundario, degradar la función) para caídas largas.',
        ),
        subject: `${from} → ${target.name}`,
        locations: [dep.ref],
        inferred: !dep.declared,
        snippet: snippet('dependencies', `- from: ${dep.from}\n  to: ${dep.to}\n  retry: { max: 3 }\n  circuitBreaker: true\n  fallback: <queue the request | secondary provider>`),
      });
    }
    return gaps;
  },
};

export const unguardedCompensation: Detector = {
  id: 'unguarded-compensation',
  category: 'recovery',
  summary: {
    en: 'An undo that moves money (a refund) can itself fail, and nothing says who finds out.',
    es: 'Una acción que deshace un movimiento de dinero (un reembolso) también puede fallar, y nada dice quién se entera.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    const seen = new Set<string>();
    for (const flow of model.flows) {
      for (const step of flow.steps) {
        const e = step.effect;
        if (!e?.undo || !e.money || e.undoFails || seen.has(e.id)) continue;
        // Only when some scenario actually relies on the undo.
        const compensates = (s: Scenario): boolean => {
          const last = lastOf(s);
          const at = stepOf(flow, last.step);
          for (let h: Handler | undefined = at?.on[last.outcome] ?? at?.on['otherwise']; h; h = h.then) if (h.action === 'compensate') return true;
          return false;
        };
        const used = ctx.scenarios.some((s) => s.flow === flow.id && s.ending === 'failed' && s.path.some((p) => p.step === step.id && p.happy) && compensates(s));
        if (!used) continue;
        seen.add(e.id);
        gaps.push({
          key: e.id,
          category: 'recovery',
          severity: 'medium',
          title: t(`Nothing is defined if “${e.undo}” fails`, `No hay nada definido si «${e.undo}» falla`),
          explanation: t(
            `The design relies on “${e.undo}” to repair “${e.label}”. Compensations fail too (expired card, closed account, provider outage). When that happens the customer is left without money and without product, and the failed compensation is usually only in a log.`,
            `El diseño confía en «${e.undo}» para reparar «${e.label}». Las compensaciones también fallan (tarjeta vencida, cuenta cerrada, caída del proveedor). Cuando eso pasa, el cliente queda sin dinero y sin producto, y la compensación fallida suele quedar solo en un log.`,
          ),
          suggestion: t('Say what happens when the undo fails: `undoFails: escalate` (with an owner) or a retry queue with an alert.', 'Indica qué pasa si deshacer falla: `undoFails: escalate` (con responsable) o una cola de reintentos con alerta.'),
          subject: subject(flow, step),
          locations: [step.ref],
          snippet: snippet(`${flow.id} › ${step.id}`, `effect:\n  id: ${e.id}\n  undo: ${e.undo}\n  undoFails: escalate`),
        });
      }
    }
    return gaps;
  },
};

export const irreversibleBeforeRisk: Detector = {
  id: 'irreversible-before-risk',
  category: 'recovery',
  summary: {
    en: 'Something that cannot be undone (an e-mail, a shipment) happens before steps that can still fail.',
    es: 'Algo que no se puede deshacer (un correo, un envío) ocurre antes de pasos que todavía pueden fallar.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const flow of model.flows) {
      flow.steps.forEach((step, i) => {
        const e = step.effect;
        if (!e?.irreversible || e.undo) return;
        const risky = flow.steps.slice(i + 1).filter((s) => s.outcomes.length > 1);
        if (risky.length === 0) return;
        const names = risky.map((s) => quote(ctx, s.action));
        const severity: Severity = e.money ? 'high' : 'medium';
        gaps.push({
          key: `${flow.id}/${step.id}`,
          category: 'recovery',
          severity,
          title: t(`“${e.label}” cannot be undone, yet ${and(ctx, names)} can still fail after it`, `«${e.label}» no se puede deshacer, pero ${and(ctx, names)} todavía puede fallar después`),
          explanation: t(
            `If a later step fails, the flow cannot take “${e.label}” back: the customer was told something that is no longer true.`,
            `Si un paso posterior falla, el flujo no puede echar atrás «${e.label}»: al cliente se le dijo algo que ya no es cierto.`,
          ),
          suggestion: t(
            `Move “${step.action}” after the steps that can fail, or define a corrective action (\`effect.undo\`, e.g. “Send correction e-mail”).`,
            `Mueve «${step.action}» después de los pasos que pueden fallar, o define una acción correctiva (\`effect.undo\`, p. ej. «Enviar correo de corrección»).`,
          ),
          subject: subject(flow, step),
          locations: [step.ref],
        });
      });
    }
    return gaps;
  },
};

export const RECOVERY_DETECTORS: Detector[] = [missingCompensation, retryWithoutIdempotency, dependencyWithoutTimeout, dependencyWithoutFallback, unguardedCompensation, irreversibleBeforeRisk];
