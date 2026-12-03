// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/**
 * Turns a parsed model file into a {@link SystemModel}: fills defaults, resolves synonyms, checks references and
 * collects every problem with its line. Structural problems throw a {@link ModelError}; doubtful things (unknown
 * fields, references to undeclared rules…) become warnings.
 */
import { ModelError, type ModelIssue } from './errors.js';
import type {
  Acceptance,
  Check,
  CheckKind,
  Component,
  ComponentKind,
  Dependency,
  Effect,
  Entity,
  EventDef,
  Flow,
  Handler,
  HandlerAction,
  Invariant,
  Rule,
  SourceRef,
  Step,
  StepKind,
  SystemModel,
  Transition,
} from './types.js';
import { clean, closest, slug, unique } from './util.js';
import { parseYaml } from './yaml.js';

export const MODEL_LIMITS = {
  components: 2000,
  flows: 1000,
  stepsPerFlow: 200,
  outcomesPerStep: 12,
  entities: 1000,
  statesPerEntity: 200,
  items: 5000,
  text: 2000,
} as const;

const ID = /^[\p{L}\p{N}][\p{L}\p{N}._\-/:]*$/u;

const COMPONENT_KINDS: Record<string, ComponentKind> = {
  service: 'service', api: 'service', backend: 'service', server: 'service', microservice: 'service',
  database: 'database', db: 'database', sql: 'database',
  queue: 'queue', broker: 'queue', topic: 'queue', bus: 'queue', stream: 'queue',
  external: 'external', 'third-party': 'external', thirdparty: 'external', provider: 'external', saas: 'external',
  ui: 'ui', frontend: 'ui', web: 'ui', app: 'ui', mobile: 'ui', client: 'ui',
  job: 'job', worker: 'job', cron: 'job', scheduler: 'job', batch: 'job',
  store: 'store', storage: 'store', cache: 'store', bucket: 'store', files: 'store',
  human: 'human', person: 'human', team: 'human', manual: 'human', operator: 'human',
};

const STEP_KINDS: Record<string, StepKind> = {
  compute: 'compute', local: 'compute', pure: 'compute',
  call: 'call', sync: 'call', http: 'call', api: 'call', rpc: 'call', request: 'call',
  external: 'external', 'third-party': 'external', provider: 'external',
  write: 'write', db: 'write', persist: 'write', save: 'write', store: 'write',
  publish: 'publish', emit: 'publish', event: 'publish', send: 'publish', enqueue: 'publish',
  wait: 'wait', await: 'wait', listen: 'wait', callback: 'wait', webhook: 'wait',
  human: 'human', manual: 'human', approval: 'human', review: 'human',
};

const CHECK_KINDS: Record<string, CheckKind> = {
  validation: 'validation', validate: 'validation', guard: 'validation', constraint: 'validation',
  reconciliation: 'reconciliation', reconcile: 'reconciliation', audit: 'reconciliation',
  monitor: 'monitor', monitoring: 'monitor', metric: 'monitor', dashboard: 'monitor', probe: 'monitor',
  alert: 'alert', alarm: 'alert', page: 'alert',
  test: 'test', 'unit-test': 'test', 'contract-test': 'test', e2e: 'test',
};

/** Outcomes a step can have when the model does not say. The first one is the happy path. */
export const DEFAULT_OUTCOMES: Record<StepKind, string[]> = {
  compute: ['success'],
  call: ['success', 'failure'],
  write: ['success', 'failure'],
  publish: ['success', 'failure'],
  external: ['success', 'failure', 'timeout'],
  wait: ['success', 'timeout'],
  human: ['success', 'rejected', 'timeout'],
};

const STEP_KIND_FOR_COMPONENT: Record<ComponentKind, StepKind> = {
  service: 'call',
  database: 'write',
  store: 'write',
  queue: 'publish',
  external: 'external',
  ui: 'call',
  job: 'call',
  human: 'human',
};

const HANDLER_WORDS: Record<string, HandlerAction> = {
  continue: 'continue', next: 'continue', proceed: 'continue',
  retry: 'retry',
  compensate: 'compensate', rollback: 'compensate', undo: 'compensate', revert: 'compensate',
  abort: 'abort', fail: 'abort', stop: 'abort',
  escalate: 'escalate', manual: 'escalate', alert: 'escalate', notify: 'escalate',
  end: 'end', done: 'end', finish: 'end', complete: 'end',
  ignore: 'ignore', skip: 'ignore',
  goto: 'goto',
};

const MONEY = /money|payment|pay|charg|paid|refund|invoice|billing|card|cobr|pago|pagad|reembols|factur|tarjeta|dinero/i;

const FIELDS = {
  root: ['system', 'name', 'description', 'version', 'teams', 'components', 'flows', 'entities', 'dependencies', 'events', 'rules', 'invariants', 'checks', 'accepted'],
  system: ['name', 'description', 'version'],
  component: ['id', 'name', 'kind', 'owner', 'critical', 'description', 'tags'],
  flow: ['id', 'name', 'owner', 'entity', 'start', 'entry', 'critical', 'trigger', 'consumes', 'description', 'steps', 'tags'],
  step: ['id', 'action', 'name', 'component', 'kind', 'outcomes', 'effect', 'undo', 'idempotent', 'timeout', 'retry', 'on', 'publishes', 'consumes', 'validates', 'set', 'description'],
  effect: ['id', 'name', 'label', 'undo', 'undoFails', 'irreversible', 'expires', 'money'],
  handler: ['do', 'action', 'to', 'target', 'set', 'notify', 'max', 'then', 'reason'],
  entity: ['id', 'name', 'states', 'initial', 'terminal', 'transitions', 'tags', 'description'],
  transition: ['from', 'to', 'on', 'by', 'timeout', 'external'],
  dependency: ['from', 'to', 'mode', 'timeout', 'retry', 'fallback', 'circuitBreaker'],
  event: ['id', 'name', 'producers', 'producer', 'consumers', 'consumer', 'deadLetter', 'description'],
  rule: ['id', 'statement', 'text', 'description', 'enforcedBy', 'owner'],
  invariant: ['id', 'statement', 'text', 'description', 'when', 'then', 'within', 'checkedBy'],
  check: ['id', 'name', 'kind', 'verifies', 'covers', 'owner', 'alertsTo', 'schedule', 'description'],
  accepted: ['gap', 'reason', 'by'],
} as const;

export interface LoadResult {
  model: SystemModel;
  warnings: string[];
}

class Reader {
  readonly issues: ModelIssue[] = [];
  readonly warnings: string[] = [];
  private readonly lines: Map<string, number>;

  constructor(lines: Map<string, number>) {
    this.lines = lines;
  }

  line(path: string): number | undefined {
    let p = path;
    for (;;) {
      const found = this.lines.get(p);
      if (found !== undefined) return found;
      const cut = Math.max(p.lastIndexOf('.'), p.lastIndexOf('['));
      if (cut <= 0) return undefined;
      p = p.slice(0, cut);
    }
  }

  ref(path: string): SourceRef {
    const line = this.line(path);
    return line === undefined ? { path } : { path, line };
  }

  error(path: string, message: string): void {
    this.issues.push({ message, path, line: this.line(path) });
  }

  warn(path: string, message: string): void {
    const line = this.line(path);
    this.warnings.push(`${line ? `line ${line}: ` : ''}${message} (${path})`);
  }

  object(value: unknown, path: string): Record<string, unknown> | undefined {
    if (value === null || value === undefined) return undefined;
    if (typeof value !== 'object' || Array.isArray(value)) {
      this.error(path, 'Expected a mapping (key: value pairs)');
      return undefined;
    }
    return value as Record<string, unknown>;
  }

  fields(obj: Record<string, unknown>, allowed: readonly string[], path: string): void {
    for (const key of Object.keys(obj)) {
      if (allowed.includes(key) || key.startsWith('x-')) continue;
      const hint = closest(key, allowed);
      this.warn(`${path}.${key}`, `Unknown field "${key}"${hint ? ` — did you mean "${hint}"?` : ''}`);
    }
  }

  text(value: unknown, path: string): string | undefined {
    if (value === null || value === undefined) return undefined;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      const s = clean(String(value)).trim();
      if (s.length > MODEL_LIMITS.text) {
        this.error(path, `Text too long (limit ${MODEL_LIMITS.text} characters)`);
        return s.slice(0, MODEL_LIMITS.text);
      }
      return s === '' ? undefined : s;
    }
    this.error(path, 'Expected text');
    return undefined;
  }

  id(value: unknown, path: string): string | undefined {
    const s = this.text(value, path);
    if (s === undefined) return undefined;
    if (!ID.test(s) || s.length > 120) {
      this.error(path, `Invalid id "${s}": use letters, digits, ".", "-", "_", "/" or ":" (no spaces)`);
      return undefined;
    }
    return s;
  }

  bool(value: unknown, path: string, fallback = false): boolean {
    if (value === null || value === undefined) return fallback;
    if (typeof value === 'boolean') return value;
    this.error(path, 'Expected true or false');
    return fallback;
  }

  list(value: unknown, path: string): string[] {
    if (value === null || value === undefined) return [];
    if (!Array.isArray(value)) {
      const one = this.text(value, path);
      return one === undefined ? [] : [one];
    }
    if (value.length > MODEL_LIMITS.items) this.error(path, `Too many items (limit ${MODEL_LIMITS.items})`);
    const out: string[] = [];
    value.slice(0, MODEL_LIMITS.items).forEach((item, i) => {
      const s = this.text(item, `${path}[${i}]`);
      if (s !== undefined) out.push(s);
    });
    return out;
  }

  /** A collection written as a list (`- id: a`) or as a map (`a: {...}`). Returns [object, path] pairs. */
  collection(value: unknown, path: string, limit: number = MODEL_LIMITS.items): Array<[Record<string, unknown>, string]> {
    if (value === null || value === undefined) return [];
    const out: Array<[Record<string, unknown>, string]> = [];
    if (Array.isArray(value)) {
      if (value.length > limit) this.error(path, `Too many items (limit ${limit})`);
      value.slice(0, limit).forEach((item, i) => {
        const p = `${path}[${i}]`;
        if (typeof item === 'string') {
          out.push([{ id: item }, p]);
          return;
        }
        const obj = this.object(item, p);
        if (obj) out.push([obj, p]);
      });
      return out;
    }
    if (typeof value === 'object') {
      const entries = Object.entries(value as Record<string, unknown>);
      if (entries.length > limit) this.error(path, `Too many items (limit ${limit})`);
      for (const [key, item] of entries.slice(0, limit)) {
        const p = `${path}.${key}`;
        if (item === null || item === undefined) {
          out.push([{ id: key }, p]);
          continue;
        }
        const obj = this.object(item, p);
        if (obj) out.push([{ id: key, ...obj }, p]);
      }
      return out;
    }
    this.error(path, 'Expected a list or a mapping');
    return out;
  }

  retry(value: unknown, path: string): { max?: number } | undefined {
    if (value === null || value === undefined || value === false) return undefined;
    if (value === true) return {};
    if (typeof value === 'number') return this.count(value, path) === undefined ? {} : { max: value };
    const obj = this.object(value, path);
    if (!obj) return undefined;
    const max = obj['max'] ?? obj['attempts'];
    if (max === undefined || max === null) return {};
    return this.count(max, `${path}.max`) === undefined ? {} : { max: max as number };
  }

  count(value: unknown, path: string): number | undefined {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000) return value;
    this.error(path, 'Expected a whole number between 0 and 1000');
    return undefined;
  }
}

function parseHandler(r: Reader, value: unknown, path: string, depth = 0): Handler | undefined {
  if (value === null || value === undefined) return undefined;
  const ref = r.ref(path);
  if (typeof value === 'string') {
    const text = value.trim();
    const arrow = /^(?:->|→|goto[\s:]+)\s*(.+)$/i.exec(text);
    if (arrow) return { action: 'goto', target: (arrow[1] as string).trim(), ref };
    const retry = /^retry[\s:(]*(\d+)?\)?$/i.exec(text);
    if (retry) return retry[1] ? { action: 'retry', max: Number(retry[1]), ref } : { action: 'retry', ref };
    const action = HANDLER_WORDS[text.toLowerCase()];
    if (!action || action === 'goto') {
      const hint = closest(text.toLowerCase(), Object.keys(HANDLER_WORDS));
      r.error(path, `Unknown handler "${text}"${hint ? ` — did you mean "${hint}"?` : ''}. Use continue, retry, compensate, abort, escalate, end, ignore or "goto <step>"`);
      return undefined;
    }
    return { action, ref };
  }
  const obj = r.object(value, path);
  if (!obj) return undefined;
  r.fields(obj, FIELDS.handler, path);
  const word = r.text(obj['do'] ?? obj['action'], `${path}.do`);
  const target = r.text(obj['to'] ?? obj['target'], `${path}.to`);
  const set = r.text(obj['set'], `${path}.set`);
  const notify = r.text(obj['notify'], `${path}.notify`);
  const reason = r.text(obj['reason'], `${path}.reason`);
  let action: HandlerAction | undefined;
  if (word) {
    const parsed = parseHandler(r, word, `${path}.do`, depth + 1);
    action = parsed?.action;
  } else if (target) action = 'goto';
  else if (notify) action = 'escalate';
  else if (set) action = 'end';
  if (!action) {
    if (!word) r.error(path, 'A handler needs "do" (continue, retry, compensate, abort, escalate, end, ignore, goto)');
    return undefined;
  }
  const handler: Handler = { action, ref };
  if (action === 'goto') {
    if (!target) r.error(path, '"goto" needs "to: <step id>"');
    else handler.target = target;
  }
  if (set) handler.set = set;
  if (notify) handler.notify = notify;
  if (reason) handler.reason = reason;
  if (obj['max'] !== undefined && obj['max'] !== null) {
    const max = r.count(obj['max'], `${path}.max`);
    if (max !== undefined) handler.max = max;
  }
  if (obj['then'] !== undefined && obj['then'] !== null) {
    if (depth > 4) r.error(`${path}.then`, 'Handlers nested too deep');
    else {
      const then = parseHandler(r, obj['then'], `${path}.then`, depth + 1);
      if (then) handler.then = then;
    }
  }
  return handler;
}

function parseEffect(r: Reader, value: unknown, path: string, stepUndo: string | undefined): Effect | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const id = r.id(value, path);
    if (!id) return undefined;
    const effect: Effect = { id, label: id, irreversible: false, expires: false, money: MONEY.test(id) };
    if (stepUndo) effect.undo = stepUndo;
    return effect;
  }
  const obj = r.object(value, path);
  if (!obj) return undefined;
  r.fields(obj, FIELDS.effect, path);
  const label = r.text(obj['label'] ?? obj['name'], `${path}.label`);
  const id = r.id(obj['id'] ?? (label ? slug(label) : undefined), `${path}.id`);
  if (!id) {
    r.error(path, 'An effect needs an "id" (for example "money.charged")');
    return undefined;
  }
  const effect: Effect = {
    id,
    label: label ?? id,
    irreversible: r.bool(obj['irreversible'], `${path}.irreversible`),
    expires: r.bool(obj['expires'], `${path}.expires`),
    money: obj['money'] === undefined || obj['money'] === null ? MONEY.test(`${id} ${label ?? ''}`) : r.bool(obj['money'], `${path}.money`),
  };
  const undo = r.text(obj['undo'], `${path}.undo`) ?? stepUndo;
  if (undo) effect.undo = undo;
  const undoFails = r.text(obj['undoFails'], `${path}.undoFails`);
  if (undoFails) effect.undoFails = undoFails;
  return effect;
}

function kindOf<T extends string>(r: Reader, table: Record<string, T>, value: unknown, path: string, what: string): T | undefined {
  const text = r.text(value, path);
  if (text === undefined) return undefined;
  const kind = table[text.toLowerCase()];
  if (!kind) {
    const hint = closest(text.toLowerCase(), Object.keys(table));
    r.error(path, `Unknown ${what} "${text}"${hint ? ` — did you mean "${hint}"?` : ''}. Valid: ${unique(Object.values(table)).join(', ')}`);
  }
  return kind;
}

/** Builds a {@link SystemModel} from parsed data. Throws {@link ModelError} with every structural problem. */
export function normalizeModel(raw: unknown, lines: Map<string, number> = new Map(), source?: string): LoadResult {
  const r = new Reader(lines);
  const root = r.object(raw, '');
  if (!root) throw new ModelError([{ message: 'The model is empty or is not a mapping. Start with "system:", "components:" and "flows:".' }]);
  r.fields(root, FIELDS.root, '');

  // ── System ──
  let name: string | undefined;
  let description: string | undefined;
  if (typeof root['system'] === 'string') name = r.text(root['system'], 'system');
  else {
    const sys = r.object(root['system'], 'system');
    if (sys) {
      r.fields(sys, FIELDS.system, 'system');
      name = r.text(sys['name'], 'system.name');
      description = r.text(sys['description'], 'system.description');
    }
  }
  name ??= r.text(root['name'], 'name') ?? 'Unnamed system';
  description ??= r.text(root['description'], 'description');

  const teams = r.collection(root['teams'], 'teams').map(([obj, p]) => r.id(obj['id'], `${p}.id`)).filter((t): t is string => !!t);

  // ── Components ──
  const components = new Map<string, Component>();
  for (const [obj, p] of r.collection(root['components'], 'components', MODEL_LIMITS.components)) {
    r.fields(obj, FIELDS.component, p);
    const id = r.id(obj['id'], `${p}.id`);
    if (!id) {
      if (obj['id'] === undefined) r.error(p, 'A component needs an "id"');
      continue;
    }
    if (components.has(id)) {
      r.error(`${p}.id`, `Duplicate component "${id}"`);
      continue;
    }
    const component: Component = {
      id,
      name: r.text(obj['name'], `${p}.name`) ?? id,
      kind: kindOf(r, COMPONENT_KINDS, obj['kind'], `${p}.kind`, 'component kind') ?? 'service',
      critical: r.bool(obj['critical'], `${p}.critical`),
      tags: r.list(obj['tags'], `${p}.tags`),
      declared: true,
      ref: r.ref(p),
    };
    const owner = r.text(obj['owner'], `${p}.owner`);
    if (owner) component.owner = owner;
    const desc = r.text(obj['description'], `${p}.description`);
    if (desc) component.description = desc;
    components.set(id, component);
  }
  const touchComponent = (id: string, path: string): void => {
    if (components.has(id)) return;
    components.set(id, { id, name: id, kind: 'service', critical: false, tags: [], declared: false, ref: r.ref(path) });
  };

  // ── Entities ──
  const entities = new Map<string, Entity>();
  for (const [obj, p] of r.collection(root['entities'], 'entities', MODEL_LIMITS.entities)) {
    r.fields(obj, FIELDS.entity, p);
    const id = r.id(obj['id'], `${p}.id`);
    if (!id) {
      if (obj['id'] === undefined) r.error(p, 'An entity needs an "id"');
      continue;
    }
    if (entities.has(id)) {
      r.error(`${p}.id`, `Duplicate entity "${id}"`);
      continue;
    }
    const transitions: Transition[] = [];
    const rawTransitions = obj['transitions'];
    if (Array.isArray(rawTransitions)) {
      rawTransitions.forEach((t, i) => {
        const tp = `${p}.transitions[${i}]`;
        if (typeof t === 'string') {
          const m = /^\s*(.+?)\s*(?:->|→)\s*(.+?)\s*(?:\((.+)\))?\s*$/.exec(t);
          if (!m) {
            r.error(tp, `Write transitions as "from -> to" or as { from, to, on }`);
            return;
          }
          const tr: Transition = { from: (m[1] as string).trim(), to: (m[2] as string).trim(), timeout: false, external: false, derived: false, ref: r.ref(tp) };
          if (m[3]) tr.on = m[3].trim();
          transitions.push(tr);
          return;
        }
        const to = r.object(t, tp);
        if (!to) return;
        r.fields(to, FIELDS.transition, tp);
        const from = r.text(to['from'], `${tp}.from`);
        const dest = r.text(to['to'], `${tp}.to`);
        if (!from || !dest) {
          r.error(tp, 'A transition needs "from" and "to"');
          return;
        }
        const tr: Transition = {
          from,
          to: dest,
          timeout: r.bool(to['timeout'], `${tp}.timeout`),
          external: r.bool(to['external'], `${tp}.external`),
          derived: false,
          ref: r.ref(tp),
        };
        const on = r.text(to['on'] ?? to['by'], `${tp}.on`);
        if (on) tr.on = on;
        transitions.push(tr);
      });
    } else if (rawTransitions !== undefined && rawTransitions !== null) {
      r.error(`${p}.transitions`, 'Expected a list of transitions');
    }
    let states = r.list(obj['states'], `${p}.states`);
    if (states.length === 0) states = unique(transitions.flatMap((t) => [t.from, t.to]));
    if (states.length > MODEL_LIMITS.statesPerEntity) r.error(`${p}.states`, `Too many states (limit ${MODEL_LIMITS.statesPerEntity})`);
    const known = new Set(states);
    const initial = r.text(obj['initial'], `${p}.initial`) ?? states[0];
    const terminal = r.list(obj['terminal'], `${p}.terminal`);
    const checkState = (s: string, path: string): void => {
      if (known.has(s)) return;
      const hint = closest(s, known);
      r.error(path, `Unknown state "${s}" of entity "${id}"${hint ? ` — did you mean "${hint}"?` : ''}`);
    };
    if (initial) checkState(initial, `${p}.initial`);
    terminal.forEach((s, i) => checkState(s, `${p}.terminal[${i}]`));
    transitions.forEach((t) => {
      checkState(t.from, `${t.ref.path}.from`);
      checkState(t.to, `${t.ref.path}.to`);
    });
    const entity: Entity = { id, name: r.text(obj['name'], `${p}.name`) ?? id, states, terminal, transitions, tags: r.list(obj['tags'], `${p}.tags`), ref: r.ref(p) };
    if (initial) entity.initial = initial;
    entities.set(id, entity);
  }

  // ── Flows ──
  const flows: Flow[] = [];
  const flowIds = new Set<string>();
  const effectIds = new Map<string, string>();
  const stepRefs = new Set<string>();
  const eventsSeen = new Map<string, { producers: Set<string>; consumers: Set<string>; path: string }>();
  const seeEvent = (id: string, path: string): { producers: Set<string>; consumers: Set<string>; path: string } => {
    let e = eventsSeen.get(id);
    if (!e) {
      e = { producers: new Set(), consumers: new Set(), path };
      eventsSeen.set(id, e);
    }
    return e;
  };

  for (const [obj, p] of r.collection(root['flows'], 'flows', MODEL_LIMITS.flows)) {
    r.fields(obj, FIELDS.flow, p);
    const nameText = r.text(obj['name'], `${p}.name`);
    const id = r.id(obj['id'] ?? (nameText ? slug(nameText) : undefined), `${p}.id`);
    if (!id) {
      if (obj['id'] === undefined) r.error(p, 'A flow needs an "id" or a "name"');
      continue;
    }
    if (flowIds.has(id)) {
      r.error(`${p}.id`, `Duplicate flow "${id}"`);
      continue;
    }
    flowIds.add(id);
    const entityId = r.text(obj['entity'], `${p}.entity`);
    const entity = entityId ? entities.get(entityId) : undefined;
    if (entityId && !entity) r.error(`${p}.entity`, `Unknown entity "${entityId}"`);
    const checkState = (s: string | undefined, path: string): void => {
      if (!s) return;
      if (!entity) {
        if (!entityId) r.error(path, `"set: ${s}" needs the flow to declare "entity:"`);
        return;
      }
      if (!entity.states.includes(s)) {
        const hint = closest(s, entity.states);
        r.error(path, `Unknown state "${s}" of entity "${entity.id}"${hint ? ` — did you mean "${hint}"?` : ''}`);
      }
    };

    const steps: Step[] = [];
    const stepIds = new Set<string>();
    const rawSteps = obj['steps'];
    if (!Array.isArray(rawSteps) || rawSteps.length === 0) r.error(`${p}.steps`, 'A flow needs a list of "steps"');
    if (Array.isArray(rawSteps) && rawSteps.length > MODEL_LIMITS.stepsPerFlow) r.error(`${p}.steps`, `Too many steps (limit ${MODEL_LIMITS.stepsPerFlow})`);
    (Array.isArray(rawSteps) ? rawSteps.slice(0, MODEL_LIMITS.stepsPerFlow) : []).forEach((rawStep, i) => {
      const sp = `${p}.steps[${i}]`;
      const so = typeof rawStep === 'string' ? { action: rawStep } : r.object(rawStep, sp);
      if (!so) return;
      r.fields(so, FIELDS.step, sp);
      const action = r.text(so['action'] ?? so['name'], `${sp}.action`);
      const stepId = r.id(so['id'] ?? (action ? slug(action) || `step-${i + 1}` : `step-${i + 1}`), `${sp}.id`);
      if (!stepId) return;
      if (stepIds.has(stepId)) {
        r.error(`${sp}.id`, `Duplicate step "${stepId}" in flow "${id}"`);
        return;
      }
      stepIds.add(stepId);
      stepRefs.add(`${id}.${stepId}`);
      const componentId = r.text(so['component'], `${sp}.component`);
      if (componentId) touchComponent(componentId, `${sp}.component`);
      const component = componentId ? components.get(componentId) : undefined;
      const kind = kindOf(r, STEP_KINDS, so['kind'], `${sp}.kind`, 'step kind') ?? (component ? STEP_KIND_FOR_COMPONENT[component.kind] : 'compute');
      let outcomes = r.list(so['outcomes'], `${sp}.outcomes`);
      if (outcomes.length === 0) outcomes = [...DEFAULT_OUTCOMES[kind]];
      const on: Record<string, Handler> = {};
      const rawOn = so['on'];
      if (rawOn !== undefined && rawOn !== null) {
        const onObj = r.object(rawOn, `${sp}.on`);
        for (const [key, h] of Object.entries(onObj ?? {})) {
          const hp = `${sp}.on.${key}`;
          const outcome = ['*', 'default', 'otherwise', 'else', 'error', 'errors'].includes(key) ? 'otherwise' : key;
          if (outcome !== 'otherwise' && !outcomes.includes(outcome)) {
            const hint = closest(outcome, outcomes);
            if (hint) r.warn(hp, `Handler for outcome "${outcome}", which this step does not have — did you mean "${hint}"? It was added as a new outcome`);
            outcomes.push(outcome);
          }
          const handler = parseHandler(r, h, hp);
          if (handler) {
            on[outcome] = handler;
            checkState(handler.set, `${hp}.set`);
            if (handler.then) checkState(handler.then.set, `${hp}.then.set`);
          }
        }
      }
      if (outcomes.length > MODEL_LIMITS.outcomesPerStep) r.error(`${sp}.outcomes`, `Too many outcomes (limit ${MODEL_LIMITS.outcomesPerStep})`);
      const stepUndo = r.text(so['undo'], `${sp}.undo`);
      const effect = parseEffect(r, so['effect'], `${sp}.effect`, stepUndo);
      if (stepUndo && !effect) r.warn(`${sp}.undo`, '"undo" has no effect to undo; add "effect:" to this step');
      if (effect) {
        const owner = effectIds.get(effect.id);
        if (owner && owner !== `${id}.${stepId}`) r.warn(`${sp}.effect`, `Effect "${effect.id}" is also produced by ${owner}`);
        else effectIds.set(effect.id, `${id}.${stepId}`);
      }
      const step: Step = {
        id: stepId,
        action: action ?? stepId,
        kind,
        outcomes,
        idempotent: r.bool(so['idempotent'], `${sp}.idempotent`),
        on,
        publishes: r.list(so['publishes'], `${sp}.publishes`),
        consumes: r.list(so['consumes'], `${sp}.consumes`),
        validates: r.list(so['validates'], `${sp}.validates`),
        ref: r.ref(sp),
      };
      if (componentId) step.component = componentId;
      if (effect) step.effect = effect;
      const timeout = r.text(so['timeout'], `${sp}.timeout`);
      if (timeout) step.timeout = timeout;
      const retry = r.retry(so['retry'], `${sp}.retry`);
      if (retry) step.retry = retry;
      const set = r.text(so['set'], `${sp}.set`);
      if (set) {
        step.set = set;
        checkState(set, `${sp}.set`);
      }
      steps.push(step);
    });

    // goto targets must exist
    for (const step of steps) {
      for (const handler of Object.values(step.on)) {
        for (let h: Handler | undefined = handler; h; h = h.then) {
          if (h.action === 'goto' && h.target && !stepIds.has(h.target)) {
            const hint = closest(h.target, stepIds);
            r.error(h.ref.path, `"goto" points to unknown step "${h.target}"${hint ? ` — did you mean "${hint}"?` : ''}`);
          }
        }
      }
    }

    const entry = r.text(obj['entry'], `${p}.entry`) ?? steps.find((s) => s.component)?.component;
    if (entry) touchComponent(entry, `${p}.entry`);
    const flow: Flow = { id, name: nameText ?? id, critical: r.bool(obj['critical'], `${p}.critical`), steps, ref: r.ref(p) };
    const owner = r.text(obj['owner'], `${p}.owner`);
    if (owner) flow.owner = owner;
    if (entityId && entity) flow.entity = entityId;
    if (entry) flow.entry = entry;
    const trigger = r.text(obj['trigger'], `${p}.trigger`);
    if (trigger) flow.trigger = trigger;
    const start = r.text(obj['start'], `${p}.start`);
    if (start) {
      checkState(start, `${p}.start`);
      flow.start = start;
    }
    for (const step of steps) {
      const producer = step.component ?? entry ?? id;
      step.publishes.forEach((e) => seeEvent(e, `${step.ref.path}.publishes`).producers.add(producer));
      step.consumes.forEach((e) => seeEvent(e, `${step.ref.path}.consumes`).consumers.add(producer));
    }
    r.list(obj['consumes'], `${p}.consumes`).forEach((e) => seeEvent(e, `${p}.consumes`).consumers.add(entry ?? id));
    flows.push(flow);
  }

  // ── Dependencies ──
  const dependencies: Dependency[] = [];
  for (const [obj, p] of r.collection(root['dependencies'], 'dependencies')) {
    r.fields(obj, FIELDS.dependency, p);
    const from = r.text(obj['from'], `${p}.from`);
    const to = r.text(obj['to'], `${p}.to`);
    if (!from || !to) {
      r.error(p, 'A dependency needs "from" and "to" (component ids)');
      continue;
    }
    touchComponent(from, `${p}.from`);
    touchComponent(to, `${p}.to`);
    const mode = r.text(obj['mode'], `${p}.mode`) ?? 'sync';
    if (mode !== 'sync' && mode !== 'async') r.error(`${p}.mode`, 'Dependency mode must be "sync" or "async"');
    const dep: Dependency = { from, to, mode: mode === 'async' ? 'async' : 'sync', circuitBreaker: r.bool(obj['circuitBreaker'], `${p}.circuitBreaker`), declared: true, usedBy: [], ref: r.ref(p) };
    const timeout = r.text(obj['timeout'], `${p}.timeout`);
    if (timeout) dep.timeout = timeout;
    const retry = r.retry(obj['retry'], `${p}.retry`);
    if (retry) dep.retry = retry;
    const fallback = r.text(obj['fallback'], `${p}.fallback`);
    if (fallback) dep.fallback = fallback;
    if (dependencies.some((d) => d.from === from && d.to === to)) r.warn(p, `Dependency ${from} → ${to} is declared twice`);
    else dependencies.push(dep);
  }
  // Infer the dependencies each flow relies on: its entry component calls every other component it uses.
  for (const flow of flows) {
    if (!flow.entry) continue;
    for (const step of flow.steps) {
      if (!step.component || step.component === flow.entry) continue;
      let dep = dependencies.find((d) => d.from === flow.entry && d.to === step.component);
      if (!dep) {
        dep = { from: flow.entry, to: step.component, mode: step.kind === 'publish' ? 'async' : 'sync', circuitBreaker: false, declared: false, usedBy: [], ref: step.ref };
        // A step-level timeout or retry counts as the dependency's recovery mechanism.
        dependencies.push(dep);
      }
      if (step.timeout && !dep.timeout && !dep.declared) dep.timeout = step.timeout;
      if (step.retry && !dep.retry && !dep.declared) dep.retry = step.retry;
      if (!dep.usedBy.includes(flow.id)) dep.usedBy.push(flow.id);
    }
  }

  // ── Events ──
  const events: EventDef[] = [];
  for (const [obj, p] of r.collection(root['events'], 'events')) {
    r.fields(obj, FIELDS.event, p);
    const id = r.id(obj['id'], `${p}.id`);
    if (!id) continue;
    if (events.some((e) => e.id === id)) {
      r.error(`${p}.id`, `Duplicate event "${id}"`);
      continue;
    }
    const seen = eventsSeen.get(id);
    const producers = unique([...r.list(obj['producers'] ?? obj['producer'], `${p}.producers`), ...(seen?.producers ?? [])]);
    const consumers = unique([...r.list(obj['consumers'] ?? obj['consumer'], `${p}.consumers`), ...(seen?.consumers ?? [])]);
    producers.concat(consumers).forEach((c) => {
      if (!components.has(c) && !flowIds.has(c)) touchComponent(c, p);
    });
    events.push({ id, producers, consumers, deadLetter: r.bool(obj['deadLetter'], `${p}.deadLetter`), declared: true, ref: r.ref(p) });
  }
  for (const [id, seen] of eventsSeen) {
    if (events.some((e) => e.id === id)) continue;
    events.push({ id, producers: [...seen.producers], consumers: [...seen.consumers], deadLetter: false, declared: false, ref: r.ref(seen.path) });
  }

  // ── Rules, invariants, checks ──
  const rules: Rule[] = [];
  for (const [obj, p] of r.collection(root['rules'], 'rules')) {
    r.fields(obj, FIELDS.rule, p);
    const statement = r.text(obj['statement'] ?? obj['text'] ?? obj['description'], `${p}.statement`);
    const id = r.id(obj['id'] ?? (statement ? slug(statement) : undefined), `${p}.id`);
    if (!id) continue;
    if (rules.some((x) => x.id === id)) {
      r.error(`${p}.id`, `Duplicate rule "${id}"`);
      continue;
    }
    const rule: Rule = { id, statement: statement ?? id, enforcedBy: r.list(obj['enforcedBy'], `${p}.enforcedBy`), ref: r.ref(p) };
    const owner = r.text(obj['owner'], `${p}.owner`);
    if (owner) rule.owner = owner;
    rules.push(rule);
  }
  const invariants: Invariant[] = [];
  for (const [obj, p] of r.collection(root['invariants'], 'invariants')) {
    r.fields(obj, FIELDS.invariant, p);
    const statement = r.text(obj['statement'] ?? obj['text'] ?? obj['description'], `${p}.statement`);
    const id = r.id(obj['id'] ?? (statement ? slug(statement) : undefined), `${p}.id`);
    if (!id) continue;
    if (invariants.some((x) => x.id === id)) {
      r.error(`${p}.id`, `Duplicate invariant "${id}"`);
      continue;
    }
    const inv: Invariant = { id, statement: statement ?? id, checkedBy: r.list(obj['checkedBy'], `${p}.checkedBy`), ref: r.ref(p) };
    const when = r.text(obj['when'], `${p}.when`);
    const then = r.text(obj['then'], `${p}.then`);
    const within = r.text(obj['within'], `${p}.within`);
    if (when) inv.when = when;
    if (then) inv.then = then;
    if (within) inv.within = within;
    for (const [field, value] of [['when', when], ['then', then]] as const) {
      if (value && !effectIds.has(value)) {
        const hint = closest(value, effectIds.keys());
        r.warn(`${p}.${field}`, `Invariant "${id}" refers to effect "${value}", which no step produces${hint ? ` — did you mean "${hint}"?` : ''}`);
      }
    }
    invariants.push(inv);
  }
  const checks: Check[] = [];
  for (const [obj, p] of r.collection(root['checks'], 'checks')) {
    r.fields(obj, FIELDS.check, p);
    const nameText = r.text(obj['name'], `${p}.name`);
    const id = r.id(obj['id'] ?? (nameText ? slug(nameText) : undefined), `${p}.id`);
    if (!id) continue;
    if (checks.some((x) => x.id === id)) {
      r.error(`${p}.id`, `Duplicate check "${id}"`);
      continue;
    }
    const check: Check = {
      id,
      name: nameText ?? id,
      kind: kindOf(r, CHECK_KINDS, obj['kind'], `${p}.kind`, 'check kind') ?? 'validation',
      verifies: r.list(obj['verifies'] ?? obj['covers'], `${p}.verifies`),
      ref: r.ref(p),
    };
    const owner = r.text(obj['owner'], `${p}.owner`);
    if (owner) check.owner = owner;
    const alertsTo = r.text(obj['alertsTo'], `${p}.alertsTo`);
    if (alertsTo) check.alertsTo = alertsTo;
    const schedule = r.text(obj['schedule'], `${p}.schedule`);
    if (schedule) check.schedule = schedule;
    checks.push(check);
  }

  // Cross references that are doubtful but not fatal.
  const knownTargets = new Set<string>([
    ...rules.map((x) => x.id),
    ...invariants.map((x) => x.id),
    ...flows.map((x) => x.id),
    ...effectIds.keys(),
    ...stepRefs,
    ...flows.flatMap((f) => f.steps.map((s) => s.id)),
    ...events.map((e) => e.id),
    ...components.keys(),
  ]);
  for (const check of checks) {
    check.verifies.forEach((v, i) => {
      if (!knownTargets.has(v)) {
        const hint = closest(v, knownTargets);
        r.warn(`${check.ref.path}.verifies[${i}]`, `Check "${check.id}" verifies "${v}", which is not a rule, invariant, flow, step, effect or event${hint ? ` — did you mean "${hint}"?` : ''}`);
      }
    });
  }
  const checkIds = new Set(checks.map((c) => c.id));
  for (const rule of rules) {
    rule.enforcedBy.forEach((e, i) => {
      if (!checkIds.has(e) && !stepRefs.has(e) && !flows.some((f) => f.steps.some((s) => s.id === e))) {
        r.warn(`${rule.ref.path}.enforcedBy[${i}]`, `Rule "${rule.id}" is enforced by "${e}", which is not a check or a step`);
      }
    });
  }
  for (const inv of invariants) {
    inv.checkedBy.forEach((c, i) => {
      if (!checkIds.has(c)) r.warn(`${inv.ref.path}.checkedBy[${i}]`, `Invariant "${inv.id}" is checked by "${c}", which is not a declared check`);
    });
  }
  const ruleIds = new Set(rules.map((x) => x.id));
  for (const flow of flows) {
    for (const step of flow.steps) {
      step.validates.forEach((v, i) => {
        if (!ruleIds.has(v)) r.warn(`${step.ref.path}.validates[${i}]`, `Step "${step.id}" validates "${v}", which is not a declared rule`);
      });
    }
  }

  // ── Accepted gaps ──
  const accepted: Acceptance[] = [];
  const rawAccepted = root['accepted'];
  if (rawAccepted && typeof rawAccepted === 'object' && !Array.isArray(rawAccepted)) {
    for (const [gap, reason] of Object.entries(rawAccepted as Record<string, unknown>)) {
      const text = r.text(reason, `accepted.${gap}`);
      accepted.push({ gap, reason: text ?? '', ref: r.ref(`accepted.${gap}`) });
    }
  } else if (Array.isArray(rawAccepted)) {
    rawAccepted.forEach((item, i) => {
      const p = `accepted[${i}]`;
      const obj = r.object(item, p);
      if (!obj) return;
      r.fields(obj, FIELDS.accepted, p);
      const gap = r.text(obj['gap'], `${p}.gap`);
      const reason = r.text(obj['reason'], `${p}.reason`);
      if (!gap) {
        r.error(p, 'An accepted gap needs "gap: <gap id>"');
        return;
      }
      if (!reason) r.warn(p, `Accepted gap "${gap}" has no "reason": say why the risk is acceptable`);
      const a: Acceptance = { gap, reason: reason ?? '', ref: r.ref(p) };
      const by = r.text(obj['by'], `${p}.by`);
      if (by) a.by = by;
      accepted.push(a);
    });
  } else if (rawAccepted !== undefined && rawAccepted !== null) {
    r.error('accepted', 'Expected a list of { gap, reason } or a map of gap id → reason');
  }

  if (flows.length === 0 && components.size === 0 && entities.size === 0) {
    r.error('', 'The model describes nothing: add at least "components" or "flows"');
  }
  if (r.issues.length > 0) throw new ModelError(r.issues);

  const model: SystemModel = {
    name,
    teams,
    components: [...components.values()],
    flows,
    entities: [...entities.values()],
    dependencies,
    events,
    rules,
    invariants,
    checks,
    accepted,
  };
  if (description) model.description = description;
  if (source) model.source = source;
  return { model, warnings: r.warnings };
}

/** Reads a model from YAML or JSON text. */
export function loadModel(text: string, source?: string): LoadResult {
  const doc = parseYaml(text);
  return normalizeModel(doc.value, doc.lines, source);
}

/** The state a flow starts in (its `start`, else the entity's initial state). */
export function flowStart(model: SystemModel, flow: Flow): string | undefined {
  if (flow.start) return flow.start;
  return model.entities.find((e) => e.id === flow.entity)?.initial;
}
