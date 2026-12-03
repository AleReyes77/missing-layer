// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/**
 * Scenario generator. Walks every flow through every outcome of every step — the happy path, each failure, each
 * timeout — and follows the handlers the model defines. Each path ends in a verdict:
 *
 *   handled       the system has an answer and ends consistent
 *   unhandled     an outcome has no answer at all
 *   inconsistent  the flow stops while completed side effects stay in place (money charged, nothing undone)
 *   stuck         the entity is left in a state nothing ever moves it out of
 *   unbounded     the flow can retry or loop forever
 *
 * This is how the engine finds situations nobody designed for: not by testing what exists, but by asking every
 * "and what if this fails right here?" the model allows.
 */
import { flowStart } from './model.js';
import type { Effect, Entity, Flow, Handler, Scenario, ScenarioStep, ScenarioVerdict, Step, SystemModel, Transition } from './types.js';

export const SCENARIO_LIMITS = {
  /** Scenarios generated per flow before stopping. */
  perFlow: 2000,
  /** Times a step may be entered in one scenario (bounds `goto` loops). */
  visitsPerStep: 2,
} as const;

/** Outcomes after which nobody knows whether the side effect happened. */
export function isUncertainOutcome(outcome: string): boolean {
  return /time.?out|unknown|no.?response|sin.?respuesta|tiempo|desconocid/i.test(outcome);
}

interface Done {
  effect: Effect;
  step: Step;
}

interface Walk {
  path: ScenarioStep[];
  done: Done[];
  uncertain: Done[];
  state: string | undefined;
  visits: Map<string, number>;
}

export interface FlowSimulation {
  flow: string;
  scenarios: Scenario[];
  /** State changes the flow performs, per entity. */
  transitions: Transition[];
  truncated: boolean;
}

/** True when a declared transition's trigger names a step of this flow (`checkout.charge` or `charge`). */
function triggeredBy(flow: Flow, on: string | undefined): boolean {
  if (!on) return false;
  return flow.steps.some((s) => on === `${flow.id}.${s.id}` || on === s.id) || on === flow.id;
}

/**
 * Whether something other than `flow` can move the entity out of `state`: a declared transition not driven by this
 * flow, a timer, or another flow that starts in that state.
 */
export function hasExit(model: SystemModel, entity: Entity, state: string, flow?: Flow): boolean {
  if (entity.transitions.some((t) => t.from === state && !t.derived && (!flow || !triggeredBy(flow, t.on)))) return true;
  return model.flows.some((f) => f !== flow && f.entity === entity.id && flowStart(model, f) === state);
}

export function simulateFlow(model: SystemModel, flow: Flow): FlowSimulation {
  const entity = flow.entity ? model.entities.find((e) => e.id === flow.entity) : undefined;
  const scenarios: Scenario[] = [];
  const transitions = new Map<string, Transition>();
  let truncated = false;
  const indexOf = new Map(flow.steps.map((s, i) => [s.id, i]));

  const derive = (from: string | undefined, to: string, step: Step): void => {
    if (!entity || from === undefined || from === to) return;
    const key = `${from}>${to}`;
    if (!transitions.has(key)) transitions.set(key, { from, to, on: `${flow.id}.${step.id}`, timeout: false, external: false, derived: true, ref: step.ref });
  };

  const finish = (w: Walk, ending: Scenario['ending'], verdict: ScenarioVerdict, dangling: Done[] = []): void => {
    let v = verdict;
    if (v === 'handled' && ending !== 'escalated' && entity && w.state !== undefined && !entity.terminal.includes(w.state) && !hasExit(model, entity, w.state, flow)) {
      v = 'stuck';
    }
    const scenario: Scenario = {
      id: `${flow.id}#${scenarios.length + 1}`,
      flow: flow.id,
      path: w.path,
      verdict: v,
      ending,
      dangling: dangling.map((d) => d.effect.id),
      uncertain: w.uncertain.map((d) => d.effect.id),
    };
    if (w.state !== undefined) scenario.endState = w.state;
    scenarios.push(scenario);
  };

  const fail = (w: Walk, compensated: boolean): void => {
    const dangling = w.done.filter((d) => !d.effect.expires && (!compensated || !d.effect.undo));
    finish(w, 'failed', dangling.length > 0 ? 'inconsistent' : 'handled', dangling);
  };

  const apply = (handler: Handler, i: number, w: Walk, step: Step, happy: boolean): void => {
    if (handler.set) {
      derive(w.state, handler.set, step);
      w.state = handler.set;
    }
    switch (handler.action) {
      case 'continue':
      case 'ignore':
        walk(i + 1, w);
        return;
      case 'goto':
        walk(indexOf.get(handler.target ?? '') ?? flow.steps.length, w);
        return;
      case 'end':
        if (happy) finish(w, 'success', 'handled');
        else fail(w, false);
        return;
      case 'abort':
        fail(w, false);
        return;
      case 'compensate':
        fail(w, true);
        return;
      case 'escalate':
        finish(w, 'escalated', 'handled', w.done.filter((d) => !d.effect.expires));
        return;
      case 'retry': {
        // A retry that eventually succeeds is the happy path, already explored. What is left: retries run out.
        const max = handler.max ?? step.retry?.max;
        if (!handler.then) {
          finish(w, 'open', max === undefined ? 'unbounded' : 'unhandled');
          return;
        }
        apply(handler.then, i, w, step, false);
        return;
      }
    }
  };

  const walk = (i: number, w: Walk): void => {
    if (scenarios.length >= SCENARIO_LIMITS.perFlow) {
      truncated = true;
      return;
    }
    const step = flow.steps[i];
    if (!step) {
      finish(w, 'success', 'handled');
      return;
    }
    const visits = (w.visits.get(step.id) ?? 0) + 1;
    if (visits > SCENARIO_LIMITS.visitsPerStep) {
      finish(w, 'open', 'unbounded');
      return;
    }
    const seen = new Map(w.visits).set(step.id, visits);
    step.outcomes.forEach((outcome, k) => {
      const happy = k === 0;
      const handler = step.on[outcome] ?? (happy ? undefined : step.on['otherwise']);
      const entry: ScenarioStep = { step: step.id, label: step.action, outcome, happy };
      if (step.component) entry.component = step.component;
      const action = handler?.action ?? (happy ? 'continue' : undefined);
      if (action) entry.handler = action;
      const next: Walk = { path: [...w.path, entry], done: [...w.done], uncertain: [...w.uncertain], state: w.state, visits: seen };
      if (happy) {
        if (step.effect) next.done.push({ effect: step.effect, step });
        if (step.set) {
          derive(next.state, step.set, step);
          next.state = step.set;
        }
        if (handler) apply(handler, i, next, step, true);
        else walk(i + 1, next);
        return;
      }
      if (step.effect && isUncertainOutcome(outcome)) next.uncertain.push({ effect: step.effect, step });
      if (!handler) {
        finish(next, 'open', 'unhandled', next.done.filter((d) => !d.effect.expires));
        return;
      }
      apply(handler, i, next, step, false);
    });
  };

  walk(0, { path: [], done: [], uncertain: [], state: flowStart(model, flow), visits: new Map() });
  return { flow: flow.id, scenarios, transitions: [...transitions.values()], truncated };
}

export interface ModelSimulation {
  scenarios: Scenario[];
  /** Transitions derived from flows, keyed by entity id. */
  derived: Map<string, Transition[]>;
  truncated: string[];
}

/** Simulates every flow. Derived transitions are also appended to each entity (marked `derived`). */
export function simulate(model: SystemModel): ModelSimulation {
  const scenarios: Scenario[] = [];
  const derived = new Map<string, Transition[]>();
  const truncated: string[] = [];
  for (const flow of model.flows) {
    const sim = simulateFlow(model, flow);
    scenarios.push(...sim.scenarios);
    if (sim.truncated) truncated.push(flow.id);
    if (flow.entity && sim.transitions.length > 0) {
      const list = derived.get(flow.entity) ?? [];
      list.push(...sim.transitions);
      derived.set(flow.entity, list);
    }
  }
  return { scenarios, derived, truncated };
}

/** Human summary of a scenario path: `Charge card ✓ → Reserve stock ✗ failure`. */
export function describePath(scenario: Scenario): string {
  return scenario.path.map((s) => `${s.label} ${s.happy ? '✓' : `✗ ${s.outcome}`}`).join(' → ');
}
