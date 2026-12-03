// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.
/**
 * Example community plugin: entities tagged `pii` (personal data) need a way to be erased.
 *
 *   missing-layer analyze model.yaml --plugin ./examples/plugins/personal-data.mjs
 *
 * Privacy laws give people the right to have their data deleted. If an entity holds personal data and no state
 * means "erased" or "anonymized", that right was never designed in.
 */
const ERASED = /delet|eras|anonymi|purg|borrad|elimin|anonimiz|suprim/i;

export default {
  name: 'personal-data',
  version: '1.0.0',
  tier: 'community',
  detectors: [
    {
      id: 'personal-data-without-erasure',
      category: 'state',
      summary: {
        en: 'An entity holds personal data (tag "pii") but has no state for erasing or anonymizing it.',
        es: 'Una entidad guarda datos personales (etiqueta "pii") pero no tiene un estado para borrarlos o anonimizarlos.',
      },
      detect(ctx) {
        return ctx.model.entities
          .filter((e) => e.tags.includes('pii') && !e.states.some((s) => ERASED.test(s)))
          .map((e) => ({
            key: e.id,
            category: 'state',
            severity: 'high',
            title: ctx.t(`“${e.name}” holds personal data and can never be erased`, `«${e.name}» guarda datos personales y nunca puede borrarse`),
            explanation: ctx.t(
              'People can ask for their data to be deleted. No state of this entity represents an erased or anonymized record, so the request has no path through the system.',
              'Las personas pueden pedir que se borren sus datos. Ningún estado de esta entidad representa un registro borrado o anonimizado, así que la solicitud no tiene camino en el sistema.',
            ),
            suggestion: ctx.t('Add an "erased" (or "anonymized") terminal state and the flow that reaches it.', 'Agrega un estado final "borrado" (o "anonimizado") y el flujo que llega a él.'),
            subject: e.name,
            locations: [e.ref],
          }));
      },
    },
  ],
};
