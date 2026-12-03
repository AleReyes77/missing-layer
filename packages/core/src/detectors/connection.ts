// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Connections that should exist: events nobody consumes or produces, components connected to nothing. */
import type { Detector, GapDraft } from '../types.js';
import { and, componentOf, quote, snippet } from './helpers.js';

export const eventWithoutConsumer: Detector = {
  id: 'event-without-consumer',
  category: 'connection',
  summary: {
    en: 'An event is published, but nothing listens to it.',
    es: 'Un evento se publica, pero nada lo escucha.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    return model.events
      .filter((e) => e.producers.length > 0 && e.consumers.length === 0)
      .map((e) => ({
        key: e.id,
        category: 'connection' as const,
        severity: 'medium' as const,
        title: t(`“${e.id}” is published, but nothing listens`, `«${e.id}» se publica, pero nada lo escucha`),
        explanation: t(
          `${and(ctx, e.producers.map((p) => quote(ctx, componentOf(model, p)?.name ?? p)))} announce${e.producers.length > 1 ? '' : 's'} it, so somebody expected a reaction. Either the consumer was never built, or it exists and is missing from the model.`,
          `${and(ctx, e.producers.map((p) => quote(ctx, componentOf(model, p)?.name ?? p)))} lo anuncia, así que alguien esperaba una reacción. O el consumidor nunca se construyó, o existe y falta en el modelo.`,
        ),
        suggestion: t('Connect the consumer that should react (a flow with `consumes:`), or stop publishing the event.', 'Conecta al consumidor que debería reaccionar (un flujo con `consumes:`), o deja de publicar el evento.'),
        subject: e.id,
        locations: [e.ref],
        snippet: snippet('flows', `- id: on-${e.id.replace(/\W+/g, '-')}\n  consumes: [${e.id}]\n  steps: [...]`),
      }));
  },
};

export const eventWithoutProducer: Detector = {
  id: 'event-without-producer',
  category: 'connection',
  summary: {
    en: 'Something waits for an event that nothing ever publishes.',
    es: 'Algo espera un evento que nada publica nunca.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    return model.events
      .filter((e) => e.consumers.length > 0 && e.producers.length === 0)
      .map((e) => ({
        key: e.id,
        category: 'connection' as const,
        severity: 'high' as const,
        title: t(`${and(ctx, e.consumers.map((c) => quote(ctx, componentOf(model, c)?.name ?? c)))} wait${e.consumers.length > 1 ? '' : 's'} for “${e.id}”, which nothing publishes`, `${and(ctx, e.consumers.map((c) => quote(ctx, componentOf(model, c)?.name ?? c)))} espera «${e.id}», que nada publica`),
        explanation: t(
          'The reaction was built, but the trigger was not. The consumer will never run, and since it never fails, nobody notices.',
          'Se construyó la reacción pero no el disparador. El consumidor nunca se va a ejecutar y, como nunca falla, nadie lo nota.',
        ),
        suggestion: t('Publish the event from the step where it happens (`publishes:`), or remove the consumer.', 'Publica el evento desde el paso donde ocurre (`publishes:`), o elimina al consumidor.'),
        subject: e.id,
        locations: [e.ref],
      }));
  },
};

export const eventWithoutDeadLetter: Detector = {
  id: 'event-without-dead-letter',
  category: 'connection',
  summary: {
    en: 'When a consumer fails to process an event, the message has nowhere to go and is lost.',
    es: 'Cuando un consumidor no logra procesar un evento, el mensaje no tiene a dónde ir y se pierde.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    return model.events
      .filter((e) => e.producers.length > 0 && e.consumers.length > 0 && !e.deadLetter)
      .map((e) => ({
        key: e.id,
        category: 'connection' as const,
        severity: 'low' as const,
        title: t(`A failed “${e.id}” message has nowhere to go`, `Un mensaje «${e.id}» que falla no tiene a dónde ir`),
        explanation: t(
          'Without a dead-letter queue, a message the consumer cannot process is retried until it is dropped. The work it represented disappears without a trace.',
          'Sin una cola de mensajes fallidos, un mensaje que el consumidor no puede procesar se reintenta hasta que se descarta. El trabajo que representaba desaparece sin dejar rastro.',
        ),
        suggestion: t('Route failed messages to a dead-letter queue with an alert, and set `deadLetter: true`.', 'Envía los mensajes fallidos a una cola de fallidos con alerta y marca `deadLetter: true`.'),
        subject: e.id,
        locations: [e.ref],
        snippet: snippet(`events › ${e.id}`, 'deadLetter: true'),
      }));
  },
};

export const isolatedComponent: Detector = {
  id: 'isolated-component',
  category: 'connection',
  summary: {
    en: 'A component is described but nothing uses it: no flow, dependency, event or check.',
    es: 'Un componente está descrito pero nada lo usa: ningún flujo, dependencia, evento ni verificación.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const used = new Set<string>();
    for (const f of model.flows) {
      if (f.entry) used.add(f.entry);
      f.steps.forEach((s) => s.component && used.add(s.component));
    }
    model.dependencies.forEach((d) => {
      used.add(d.from);
      used.add(d.to);
    });
    model.events.forEach((e) => [...e.producers, ...e.consumers].forEach((c) => used.add(c)));
    model.checks.forEach((c) => c.verifies.forEach((v) => used.add(v)));
    return model.components
      .filter((c) => c.declared && !used.has(c.id))
      .map((c) => ({
        key: c.id,
        category: 'connection' as const,
        severity: 'low' as const,
        title: t(`“${c.name}” is connected to nothing`, `«${c.name}» no está conectado a nada`),
        explanation: t(
          'Either the flows that use it are missing from the model (so their gaps are invisible), or it is dead weight that still costs money and attack surface.',
          'O faltan en el modelo los flujos que lo usan (y sus vacíos quedan invisibles), o es peso muerto que sigue costando dinero y superficie de ataque.',
        ),
        suggestion: t('Model the flows that use it, or retire it.', 'Modela los flujos que lo usan, o retíralo.'),
        subject: c.name,
        locations: [c.ref],
      }));
  },
};

export const undescribedComponent: Detector = {
  id: 'undescribed-component',
  category: 'connection',
  summary: {
    en: 'A component is used by flows or dependencies but never described (kind, owner, criticality).',
    es: 'Un componente se usa en flujos o dependencias pero nunca se describe (tipo, responsable, criticidad).',
  },
  detect(ctx) {
    const { model, t } = ctx;
    if (model.components.every((c) => !c.declared)) {
      const names = model.components.map((c) => c.id);
      if (names.length === 0) return [];
      return [
        {
          key: '*',
          category: 'connection' as const,
          severity: 'low' as const,
          title: t('The components are not described', 'Los componentes no están descritos'),
          explanation: t(
            `The flows use ${and(ctx, names.map((n) => quote(ctx, n)))}, but none of them says what it is, who owns it or whether it is critical. External services and owners drive half of the analysis.`,
            `Los flujos usan ${and(ctx, names.map((n) => quote(ctx, n)))}, pero ninguno dice qué es, quién lo administra o si es crítico. Los servicios externos y los responsables alimentan la mitad del análisis.`,
          ),
          suggestion: t('Add a `components:` section with kind, owner and critical for each one.', 'Agrega una sección `components:` con tipo, responsable y criticidad para cada uno.'),
          subject: t('components', 'componentes'),
          locations: [],
          snippet: snippet('components', names.slice(0, 3).map((n) => `- id: ${n}\n  kind: service\n  owner: <team>`).join('\n')),
        },
      ];
    }
    return model.components
      .filter((c) => !c.declared)
      .map((c) => ({
        key: c.id,
        category: 'connection' as const,
        severity: 'low' as const,
        title: t(`“${c.id}” is used but never described`, `«${c.id}» se usa pero nunca se describe`),
        explanation: t('Without its kind, owner and criticality the engine cannot tell whether calls to it need timeouts, fallbacks or monitoring.', 'Sin su tipo, responsable y criticidad el motor no puede saber si las llamadas a él necesitan tiempo límite, plan B o monitoreo.'),
        suggestion: t('Describe it under `components:`.', 'Descríbelo en `components:`.'),
        subject: c.id,
        locations: [c.ref],
        snippet: snippet('components', `- id: ${c.id}\n  kind: <service | external | database | queue>\n  owner: <team>`),
      }));
  },
};

export const undeclaredDependency: Detector = {
  id: 'undeclared-dependency',
  category: 'connection',
  summary: {
    en: 'A flow makes one component call another, but the dependency is not part of the architecture description.',
    es: 'Un flujo hace que un componente llame a otro, pero esa dependencia no está en la descripción de la arquitectura.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    if (!model.dependencies.some((d) => d.declared)) return []; // nothing declared at all: not a modelling style the user chose
    return model.dependencies
      .filter((d) => !d.declared)
      .map<GapDraft>((d) => ({
        key: `${d.from}->${d.to}`,
        category: 'connection',
        severity: 'low',
        title: t(`“${componentOf(model, d.from)?.name ?? d.from}” depends on “${componentOf(model, d.to)?.name ?? d.to}”, but the architecture does not say so`, `«${componentOf(model, d.from)?.name ?? d.from}» depende de «${componentOf(model, d.to)?.name ?? d.to}», pero la arquitectura no lo dice`),
        explanation: t(
          `The flow ${d.usedBy.join(', ')} creates this dependency. Undeclared dependencies are the ones nobody reviews for timeouts, limits and failure modes.`,
          `El flujo ${d.usedBy.join(', ')} crea esta dependencia. Las dependencias no declaradas son las que nadie revisa en tiempos límite, cuotas y modos de falla.`,
        ),
        suggestion: t('Declare it under `dependencies:` with its timeout and recovery mechanism.', 'Declárala en `dependencies:` con su tiempo límite y su mecanismo de recuperación.'),
        subject: `${d.from} → ${d.to}`,
        locations: [d.ref],
        inferred: true,
        snippet: snippet('dependencies', `- from: ${d.from}\n  to: ${d.to}\n  timeout: 5s\n  retry: { max: 3 }`),
      }));
  },
};

export const CONNECTION_DETECTORS: Detector[] = [eventWithoutProducer, eventWithoutConsumer, undeclaredDependency, eventWithoutDeadLetter, undescribedComponent, isolatedComponent];
