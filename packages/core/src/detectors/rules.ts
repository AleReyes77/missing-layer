// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Business rules without validation. */
import type { Detector, GapDraft, Rule, Step, SystemModel } from '../types.js';
import { componentOf, snippet } from './helpers.js';

const MONEY_RULE = /price|discount|refund|limit|amount|credit|balance|precio|descuento|reembols|l[ií]mite|monto|saldo|cr[eé]dito/i;

/** Steps that enforce a rule: listed in `enforcedBy` (as `flow.step` or `step`) or declaring `validates`. */
export function enforcingSteps(model: SystemModel, rule: Rule): Step[] {
  return model.flows.flatMap((f) => f.steps.filter((s) => s.validates.includes(rule.id) || rule.enforcedBy.includes(s.id) || rule.enforcedBy.includes(`${f.id}.${s.id}`)));
}

export function ruleEnforced(model: SystemModel, rule: Rule): boolean {
  const checkIds = new Set(model.checks.map((c) => c.id));
  return rule.enforcedBy.some((e) => checkIds.has(e)) || model.checks.some((c) => c.verifies.includes(rule.id)) || enforcingSteps(model, rule).length > 0;
}

export const unenforcedRule: Detector = {
  id: 'unenforced-rule',
  category: 'rule',
  summary: {
    en: 'A business rule is stated, but no step validates it and no check verifies it.',
    es: 'Una regla de negocio está escrita, pero ningún paso la valida y ninguna verificación la comprueba.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const rule of model.rules) {
      if (ruleEnforced(model, rule)) continue;
      gaps.push({
        key: rule.id,
        category: 'rule',
        severity: MONEY_RULE.test(rule.statement) ? 'high' : 'medium',
        title: t(`“${rule.statement}” is written down, but nothing enforces it`, `«${rule.statement}» está escrita, pero nada la hace cumplir`),
        explanation: t(
          'The rule lives in a document or in people\'s heads. Any new screen, import, script or API call can break it, and nothing will complain.',
          'La regla vive en un documento o en la cabeza de las personas. Cualquier pantalla nueva, importación, script o llamada a la API puede romperla y nada se quejará.',
        ),
        suggestion: t('Validate it in the step that writes the data (`validates: [rule id]`) — on the server — and add a check that finds existing violations.', 'Valídala en el paso que escribe los datos (`validates: [id de la regla]`), en el servidor, y agrega una verificación que encuentre las violaciones existentes.'),
        subject: rule.statement,
        locations: [rule.ref],
        snippet: snippet(t('the step that writes the data', 'el paso que escribe los datos'), `validates: [${rule.id}]`),
      });
    }
    return gaps;
  },
};

export const clientOnlyRule: Detector = {
  id: 'client-only-rule',
  category: 'rule',
  summary: {
    en: 'A business rule is only validated in the user interface, so a direct API call bypasses it.',
    es: 'Una regla de negocio solo se valida en la interfaz, así que una llamada directa a la API se la salta.',
  },
  detect(ctx) {
    const { model, t } = ctx;
    const gaps: GapDraft[] = [];
    for (const rule of model.rules) {
      const steps = enforcingSteps(model, rule);
      if (steps.length === 0) continue;
      const serverSide = steps.some((s) => componentOf(model, s.component)?.kind !== 'ui');
      const checked = model.checks.some((c) => c.verifies.includes(rule.id) || rule.enforcedBy.includes(c.id));
      if (serverSide || checked) continue;
      gaps.push({
        key: rule.id,
        category: 'rule',
        severity: 'high',
        title: t(`“${rule.statement}” is only enforced in the user interface`, `«${rule.statement}» solo se valida en la interfaz`),
        explanation: t(
          'Interface validation is a convenience for honest users. Anyone calling the API directly (a script, an integration, an attacker) skips it.',
          'La validación en la interfaz es una comodidad para usuarios honestos. Quien llame directo a la API (un script, una integración, un atacante) se la salta.',
        ),
        suggestion: t('Validate the rule again in the service that persists the data.', 'Vuelve a validar la regla en el servicio que guarda los datos.'),
        subject: rule.statement,
        locations: [rule.ref, ...steps.map((s) => s.ref)],
      });
    }
    return gaps;
  },
};

export const RULE_DETECTORS: Detector[] = [unenforcedRule, clientOnlyRule];
