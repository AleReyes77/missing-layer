// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.
import type { GapCategory, Lang, ScenarioVerdict, Severity } from './types.js';

type Text = { en: string; es: string };

export const CATEGORY_LABEL: Record<GapCategory, Text> = {
  response: { en: 'Situations without a defined response', es: 'Situaciones sin respuesta definida' },
  recovery: { en: 'Failures and dependencies without recovery', es: 'Fallas y dependencias sin recuperación' },
  verification: { en: 'Missing verifications', es: 'Verificaciones que faltan' },
  state: { en: 'States without transitions', es: 'Estados sin transiciones' },
  rule: { en: 'Rules without validation', es: 'Reglas sin validación' },
  connection: { en: 'Connections that should exist', es: 'Conexiones que deberían existir' },
  ownership: { en: 'Processes without an owner', es: 'Procesos sin responsable' },
};

export const CATEGORY_SHORT: Record<GapCategory, Text> = {
  response: { en: 'response', es: 'respuesta' },
  recovery: { en: 'recovery', es: 'recuperación' },
  verification: { en: 'verification', es: 'verificación' },
  state: { en: 'state', es: 'estado' },
  rule: { en: 'rule', es: 'regla' },
  connection: { en: 'connection', es: 'conexión' },
  ownership: { en: 'ownership', es: 'responsable' },
};

export const SEVERITY_LABEL: Record<Severity, Text> = {
  critical: { en: 'critical', es: 'crítico' },
  high: { en: 'high', es: 'alto' },
  medium: { en: 'medium', es: 'medio' },
  low: { en: 'low', es: 'bajo' },
};

/** Used after a count: "3 critical" / "3 críticos". */
export const SEVERITY_COUNT_LABEL: Record<Severity, Text> = {
  critical: { en: 'critical', es: 'críticos' },
  high: { en: 'high', es: 'altos' },
  medium: { en: 'medium', es: 'medios' },
  low: { en: 'low', es: 'bajos' },
};

/** The severity word that goes after a count: "1 crítico", "3 críticos", "0 críticos". */
export function severityCountLabel(lang: Lang, s: Severity, n: number): string {
  return n === 1 ? SEVERITY_LABEL[s][lang] : SEVERITY_COUNT_LABEL[s][lang];
}

export function severityCount(lang: Lang, s: Severity, n: number): string {
  return `${n} ${severityCountLabel(lang, s, n)}`;
}

const VERDICT_PLURAL_ES: Record<ScenarioVerdict, string> = {
  handled: 'con respuesta',
  unhandled: 'sin respuesta',
  inconsistent: 'inconsistentes',
  stuck: 'atascados',
  unbounded: 'sin fin',
};

/** A verdict after a count: "5 stuck" / "5 atascados". */
export function verdictCount(lang: Lang, v: ScenarioVerdict, n: number): string {
  return `${n} ${lang === 'es' && n !== 1 ? VERDICT_PLURAL_ES[v] : VERDICT_LABEL[v][lang]}`;
}

/** "1 accepted" / "1 aceptado" / "2 aceptados". */
export function acceptedCount(lang: Lang, n: number): string {
  return `${n} ${n === 1 ? UI.acceptedOne[lang] : UI.accepted[lang]}`;
}

/** "1 gap" / "3 gaps" / "1 vacío" / "3 vacíos". */
export function gapCount(lang: Lang, n: number): string {
  return `${n} ${n === 1 ? UI.gap[lang] : UI.gaps[lang]}`;
}

export const VERDICT_LABEL: Record<ScenarioVerdict, Text> = {
  handled: { en: 'handled', es: 'con respuesta' },
  unhandled: { en: 'no answer', es: 'sin respuesta' },
  inconsistent: { en: 'inconsistent', es: 'inconsistente' },
  stuck: { en: 'stuck', es: 'atascado' },
  unbounded: { en: 'endless', es: 'sin fin' },
};

const UI = {
  title: { en: 'The Missing Layer', es: 'The Missing Layer' },
  tagline: { en: 'What your system should have and was never built', es: 'Lo que tu sistema debería tener y nunca se construyó' },
  completeness: { en: 'Design completeness', es: 'Completitud del diseño' },
  gaps: { en: 'gaps', es: 'vacíos' },
  gap: { en: 'gap', es: 'vacío' },
  accepted: { en: 'accepted', es: 'aceptados' },
  acceptedOne: { en: 'accepted', es: 'aceptado' },
  scenarios: { en: 'Scenarios', es: 'Escenarios' },
  generated: { en: 'generated', es: 'generados' },
  noGaps: { en: 'No gaps found. Every outcome in the model has an answer.', es: 'No se encontraron vacíos. Cada resultado del modelo tiene respuesta.' },
  why: { en: 'Why it matters', es: 'Por qué importa' },
  build: { en: 'What to build', es: 'Qué construir' },
  scenario: { en: 'Scenario', es: 'Escenario' },
  where: { en: 'Where', es: 'Dónde' },
  evidence: { en: 'Evidence', es: 'Evidencia' },
  inferred: { en: 'inferred', es: 'deducido' },
  acceptedBecause: { en: 'Accepted', es: 'Aceptado' },
  coverage: { en: 'Coverage', es: 'Cobertura' },
  warnings: { en: 'Model warnings', es: 'Advertencias del modelo' },
  flows: { en: 'Flows', es: 'Flujos' },
  missingLayer: { en: 'The missing layer, flow by flow', es: 'La capa que falta, flujo por flujo' },
  missingLayerHint: {
    en: 'Solid shapes exist in the design. Dashed shapes are what the scenarios show is missing.',
    es: 'Las formas sólidas existen en el diseño. Las punteadas son lo que los escenarios muestran que falta.',
  },
  matrix: { en: 'Scenario matrix', es: 'Matriz de escenarios' },
  byCategory: { en: 'What is missing, by kind', es: 'Qué falta, por tipo' },
  allGaps: { en: 'Gaps, most severe first', es: 'Vacíos, del más grave al menor' },
  noAnswer: { en: 'no answer', es: 'sin respuesta' },
  dangling: { en: 'stays done', es: 'queda hecho' },
  unverified: { en: 'unverified hand-off', es: 'traspaso sin verificar' },
  undo: { en: 'undo', es: 'deshacer' },
  verdict: { en: 'Verdict', es: 'Veredicto' },
  generatedBy: { en: 'Generated by', es: 'Generado por' },
  model: { en: 'Model', es: 'Modelo' },
  id: { en: 'id', es: 'id' },
  fix: { en: 'Fix', es: 'Arreglo' },
  outcomesHandled: { en: 'Outcomes with a response', es: 'Resultados con respuesta' },
  scenariosHandled: { en: 'Scenarios handled', es: 'Escenarios con respuesta' },
  rulesEnforced: { en: 'Rules enforced', es: 'Reglas que se hacen cumplir' },
  invariantsVerified: { en: 'Invariants verified', es: 'Invariantes verificados' },
  handoffsVerified: { en: 'Hand-offs verified', es: 'Traspasos verificados' },
  owned: { en: 'Flows and components with an owner', es: 'Flujos y componentes con responsable' },
  recoverable: { en: 'Dependencies with recovery', es: 'Dependencias con recuperación' },
  statesHealthy: { en: 'States without problems', es: 'Estados sin problemas' },
  before: { en: 'Before', es: 'Antes' },
  after: { en: 'After', es: 'Después' },
  closed: { en: 'Closed', es: 'Cerrados' },
  opened: { en: 'New', es: 'Nuevos' },
  remaining: { en: 'Still open', es: 'Siguen abiertos' },
} satisfies Record<string, Text>;

export type UiKey = keyof typeof UI;

export function ui(lang: Lang, key: UiKey): string {
  return UI[key][lang];
}

export function categoryLabel(lang: Lang, c: GapCategory): string {
  return CATEGORY_LABEL[c][lang];
}

export function severityLabel(lang: Lang, s: Severity): string {
  return SEVERITY_LABEL[s][lang];
}

export function verdictLabel(lang: Lang, v: ScenarioVerdict): string {
  return VERDICT_LABEL[v][lang];
}

export function parseLang(value: string | undefined): Lang {
  return value?.toLowerCase().startsWith('es') ? 'es' : 'en';
}
