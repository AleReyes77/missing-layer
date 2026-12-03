// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Report language. */
export type Lang = 'en' | 'es';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

/**
 * The seven kinds of absence The Missing Layer looks for.
 *
 * - connection:   connections that should exist (events nobody consumes, dependencies nobody declared)
 * - verification: checks that are missing (invariants nobody verifies, hand-offs nobody reconciles)
 * - ownership:    processes without an owner
 * - state:        states without transitions (dead ends, traps, unbounded waits)
 * - rule:         business rules without validation
 * - recovery:     dependencies and failures without a recovery mechanism (compensation, timeout, fallback)
 * - response:     situations the system has no defined answer for
 */
export type GapCategory = 'connection' | 'verification' | 'ownership' | 'state' | 'rule' | 'recovery' | 'response';

export const CATEGORIES: readonly GapCategory[] = ['response', 'recovery', 'verification', 'state', 'rule', 'connection', 'ownership'];
export const SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low'];

export type ComponentKind = 'service' | 'database' | 'queue' | 'external' | 'ui' | 'job' | 'store' | 'human';
export type StepKind = 'compute' | 'call' | 'external' | 'write' | 'publish' | 'wait' | 'human';
export type HandlerAction = 'continue' | 'retry' | 'compensate' | 'abort' | 'escalate' | 'end' | 'ignore' | 'goto';
export type CheckKind = 'validation' | 'reconciliation' | 'monitor' | 'alert' | 'test';

/** Where something was declared in the model file. */
export interface SourceRef {
  /** Path inside the model, e.g. `flows[0].steps[2].on.failure`. */
  path: string;
  /** 1-based line in the model file, when known. */
  line?: number;
}

export interface Component {
  id: string;
  name: string;
  kind: ComponentKind;
  owner?: string;
  critical: boolean;
  description?: string;
  tags: string[];
  /** False when the component was only referenced, never described. */
  declared: boolean;
  ref: SourceRef;
}

/** A side effect a step leaves in the world when it succeeds (money charged, stock reserved, e-mail sent…). */
export interface Effect {
  id: string;
  label: string;
  /** Name of the action that undoes it (refund, release stock…). */
  undo?: string;
  /** What happens when the undo itself fails (`escalate`, `retry`, a team…). */
  undoFails?: string;
  /** It cannot be undone (an e-mail sent, a parcel handed over). */
  irreversible: boolean;
  /** It expires by itself (a reservation with a time-to-live); no undo needed. */
  expires: boolean;
  /** It moves money. Raises the severity of every gap that leaves it dangling. */
  money: boolean;
}

export interface Handler {
  action: HandlerAction;
  /** `goto` target step. */
  target?: string;
  /** Entity state set when the handler runs. */
  set?: string;
  /** Who is told (escalation, alerts). */
  notify?: string;
  /** Maximum attempts for `retry`. */
  max?: number;
  /** What happens after retries are exhausted. */
  then?: Handler;
  /** Free-text justification (`ignore` on purpose…). */
  reason?: string;
  ref: SourceRef;
}

export interface Step {
  id: string;
  action: string;
  component?: string;
  kind: StepKind;
  /** Possible outcomes. The first one is the happy path. */
  outcomes: string[];
  effect?: Effect;
  idempotent: boolean;
  timeout?: string;
  retry?: { max?: number };
  on: Record<string, Handler>;
  publishes: string[];
  consumes: string[];
  validates: string[];
  /** Entity state reached when the step succeeds. */
  set?: string;
  ref: SourceRef;
}

export interface Flow {
  id: string;
  name: string;
  owner?: string;
  entity?: string;
  /** Entity state the flow starts in. Defaults to the entity's initial state. */
  start?: string;
  /** Component that orchestrates the flow. Defaults to the first step's component. */
  entry?: string;
  critical: boolean;
  trigger?: string;
  steps: Step[];
  ref: SourceRef;
}

export interface Transition {
  from: string;
  to: string;
  on?: string;
  /** Fired by a timer (stale cleanup, expiry). */
  timeout: boolean;
  /** Fired by something outside the system's control (a person, a carrier, a webhook). */
  external: boolean;
  /** Derived from a flow step rather than declared. */
  derived: boolean;
  ref: SourceRef;
}

export interface Entity {
  id: string;
  name: string;
  states: string[];
  initial?: string;
  terminal: string[];
  transitions: Transition[];
  tags: string[];
  ref: SourceRef;
}

export interface Dependency {
  from: string;
  to: string;
  mode: 'sync' | 'async';
  timeout?: string;
  retry?: { max?: number };
  fallback?: string;
  circuitBreaker: boolean;
  /** False when the engine inferred it from a flow. */
  declared: boolean;
  /** Flows that rely on it. */
  usedBy: string[];
  ref: SourceRef;
}

export interface EventDef {
  id: string;
  producers: string[];
  consumers: string[];
  deadLetter: boolean;
  declared: boolean;
  ref: SourceRef;
}

export interface Rule {
  id: string;
  statement: string;
  enforcedBy: string[];
  owner?: string;
  ref: SourceRef;
}

export interface Invariant {
  id: string;
  statement: string;
  /** Effect id that makes the invariant apply ("money.charged"). */
  when?: string;
  /** Effect id that must follow ("shipment.registered"). */
  then?: string;
  within?: string;
  checkedBy: string[];
  ref: SourceRef;
}

export interface Check {
  id: string;
  name: string;
  kind: CheckKind;
  /** Ids of rules, invariants, flows or effects this check verifies. */
  verifies: string[];
  owner?: string;
  alertsTo?: string;
  schedule?: string;
  ref: SourceRef;
}

/** A gap the team looked at and consciously accepted. */
export interface Acceptance {
  gap: string;
  reason: string;
  by?: string;
  ref: SourceRef;
}

export interface SystemModel {
  name: string;
  description?: string;
  teams: string[];
  components: Component[];
  flows: Flow[];
  entities: Entity[];
  dependencies: Dependency[];
  events: EventDef[];
  rules: Rule[];
  invariants: Invariant[];
  checks: Check[];
  accepted: Acceptance[];
  /** File the model was read from, for report locations. */
  source?: string;
}

// ───────────────────────────── Scenarios ─────────────────────────────

export interface ScenarioStep {
  step: string;
  label: string;
  component?: string;
  outcome: string;
  happy: boolean;
  handler?: HandlerAction;
}

/**
 * - handled:      the system has a defined answer and ends consistent
 * - unhandled:    some outcome has no defined answer
 * - inconsistent: the flow stops while side effects stay done and nobody undoes them
 * - stuck:        the entity is left in a state nothing ever moves it out of
 * - unbounded:    the flow can loop or retry forever
 */
export type ScenarioVerdict = 'handled' | 'unhandled' | 'inconsistent' | 'stuck' | 'unbounded';

export interface Scenario {
  id: string;
  flow: string;
  path: ScenarioStep[];
  verdict: ScenarioVerdict;
  /** How the flow ended: success, failed (handled failure), escalated, open (no answer). */
  ending: 'success' | 'failed' | 'escalated' | 'open';
  /** Entity state when the scenario ends. */
  endState?: string;
  /** Effects that are done and not undone when the scenario ends in failure. */
  dangling: string[];
  /** Effects whose outcome is unknown (the step timed out). */
  uncertain: string[];
}

// ───────────────────────────── Gaps & report ─────────────────────────────

export interface Gap {
  /** Stable id: `<detector>:<subject>`. Use it in `accepted:` to acknowledge a gap. */
  id: string;
  detector: string;
  category: GapCategory;
  severity: Severity;
  title: string;
  /** Why it matters. */
  explanation: string;
  /** What to build. */
  suggestion: string;
  /** Short human locator, e.g. `checkout › Reserve stock`. */
  subject: string;
  evidence: string[];
  locations: SourceRef[];
  scenario?: Scenario;
  /** YAML fragment that would close the gap. */
  snippet?: string;
  /** True when the engine inferred the expectation instead of reading it from the model. */
  inferred: boolean;
  accepted?: { reason: string; by?: string };
}

export interface Coverage {
  scenarios: { total: number; handled: number; unhandled: number; inconsistent: number; stuck: number; unbounded: number };
  outcomes: { total: number; handled: number };
  rules: { total: number; enforced: number };
  invariants: { total: number; verified: number };
  handoffs: { total: number; verified: number };
  ownership: { total: number; owned: number };
  dependencies: { total: number; recoverable: number };
  states: { total: number; healthy: number };
}

export interface Report {
  tool: { name: string; version: string };
  lang: Lang;
  generatedAt: string;
  model: {
    name: string;
    description?: string;
    source?: string;
    counts: { components: number; flows: number; steps: number; entities: number; events: number; rules: number; invariants: number; checks: number };
  };
  /** Design completeness, 0–100. */
  score: number;
  coverage: Coverage;
  gaps: Gap[];
  scenarios: Scenario[];
  summary: {
    open: number;
    accepted: number;
    bySeverity: Record<Severity, number>;
    byCategory: Record<GapCategory, number>;
  };
  /** Model problems that did not stop the analysis (unknown fields, dangling references…). */
  warnings: string[];
}

// ───────────────────────────── Extension points ─────────────────────────────

/** A gap as a detector returns it. The engine fills in ids, acceptance and ordering. */
export interface GapDraft {
  detector?: string;
  /** Unique inside the detector; becomes part of the gap id. */
  key: string;
  category: GapCategory;
  severity: Severity;
  title: string;
  explanation: string;
  suggestion: string;
  subject: string;
  evidence?: string[];
  locations?: SourceRef[];
  scenario?: Scenario;
  snippet?: string;
  inferred?: boolean;
}

export interface DetectorContext {
  model: SystemModel;
  scenarios: Scenario[];
  /** State changes the flows perform, per entity id (not declared in `transitions`, derived from steps). */
  derivedTransitions: Map<string, Transition[]>;
  lang: Lang;
  /** Localize: returns `en` or `es`. */
  t: (en: string, es: string) => string;
}

export interface Detector {
  id: string;
  category: GapCategory;
  /** One-line description in both languages, for `missing-layer explain`. */
  summary: { en: string; es: string };
  detect: (ctx: DetectorContext) => GapDraft[];
}

export interface MissingLayerPlugin {
  name: string;
  version?: string;
  tier?: 'community' | 'premium';
  detectors?: Detector[];
  /** Enrich or reshape the final report. */
  transformReport?: (report: Report, ctx: DetectorContext) => Report;
}

export interface AnalyzeOptions {
  lang?: Lang;
  plugins?: MissingLayerPlugin[];
  /** Only run detectors of these categories. */
  categories?: GapCategory[];
  /** Fixed timestamp (tests, reproducible reports). */
  now?: Date;
}
