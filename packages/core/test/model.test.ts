import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadModel, ModelError } from '@missing-layer/core';

describe('model', () => {
  it('fills defaults from the component kind', () => {
    const { model } = loadModel(`
components:
  - { id: pay, kind: external }
  - { id: db, kind: database }
  - { id: q, kind: queue }
  - { id: ops, kind: human }
flows:
  - id: f
    steps:
      - { id: a, component: pay }
      - { id: b, component: db }
      - { id: c, component: q }
      - { id: d, component: ops }
      - { id: e }
`);
    const steps = model.flows[0]?.steps ?? [];
    assert.deepEqual(steps.map((s) => s.kind), ['external', 'write', 'publish', 'human', 'compute']);
    assert.deepEqual(steps[0]?.outcomes, ['success', 'failure', 'timeout']);
    assert.deepEqual(steps[3]?.outcomes, ['success', 'rejected', 'timeout']);
    assert.deepEqual(steps[4]?.outcomes, ['success']);
  });

  it('accepts collections written as maps and synonyms for kinds', () => {
    const { model } = loadModel(`
components:
  shop: { kind: frontend }
  stripe: { kind: third-party, critical: true }
flows:
  checkout:
    steps:
      - action: Pay now
        component: stripe
`);
    assert.deepEqual(model.components.map((c) => [c.id, c.kind]), [['shop', 'ui'], ['stripe', 'external']]);
    assert.equal(model.flows[0]?.id, 'checkout');
    assert.equal(model.flows[0]?.steps[0]?.id, 'pay-now');
  });

  it('parses handler shorthands and objects', () => {
    const { model } = loadModel(`
entities: [{ id: o, states: [new, failed, done], terminal: [failed, done] }]
flows:
  - id: f
    entity: o
    steps:
      - id: a
        kind: external
        on:
          failure: retry 3
          timeout: { do: retry, max: 2, then: { do: end, set: failed } }
          declined: -> b
      - id: b
        kind: call
        on: { failure: escalate, otherwise: abort }
`);
    const [a, b] = model.flows[0]?.steps ?? [];
    assert.equal(a?.on['failure']?.action, 'retry');
    assert.equal(a?.on['failure']?.max, 3);
    assert.equal(a?.on['timeout']?.then?.set, 'failed');
    assert.equal(a?.on['declined']?.target, 'b');
    assert.ok(a?.outcomes.includes('declined'), 'a handler for a new outcome adds the outcome');
    assert.equal(b?.on['otherwise']?.action, 'abort');
  });

  it('collects every structural error with its line', () => {
    assert.throws(
      () =>
        loadModel(`components:
  - id: a
    kind: servise
entities:
  - id: o
    states: [new, done]
    terminal: [finished]
flows:
  - id: f
    entity: o
    steps:
      - id: s
        set: nowhere
        on:
          failure: goto missing
`),
      (error: unknown) => {
        assert.ok(error instanceof ModelError);
        const text = error.issues.map((i) => `${i.line}:${i.message}`).join('\n');
        assert.match(text, /3:Unknown component kind "servise" — did you mean "service"\?/);
        assert.match(text, /7:Unknown state "finished"/);
        assert.match(text, /13:Unknown state "nowhere"/);
        assert.match(text, /15:"goto" points to unknown step "missing"/);
        return true;
      },
    );
  });

  it('warns about unknown fields with a hint, without failing', () => {
    const { warnings } = loadModel(`flows:\n  - id: f\n    owenr: ops\n    steps: [a]\n`);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0] ?? '', /line 3: Unknown field "owenr" — did you mean "owner"\?/);
  });

  it('infers dependencies, undeclared components and events from flows', () => {
    const { model } = loadModel(`
components: [{ id: api }]
flows:
  - id: f
    steps:
      - { id: a, component: api }
      - { id: b, component: mail, timeout: 2s, publishes: [sent] }
  - id: g
    consumes: [sent]
    steps: [x]
`);
    const dep = model.dependencies.find((d) => d.from === 'api' && d.to === 'mail');
    assert.ok(dep && !dep.declared);
    assert.equal(dep.timeout, '2s');
    assert.equal(model.components.find((c) => c.id === 'mail')?.declared, false);
    const event = model.events.find((e) => e.id === 'sent');
    assert.deepEqual(event?.producers, ['mail']);
    assert.deepEqual(event?.consumers, ['g']);
  });

  it('detects money in effect names in English and Spanish', () => {
    const { model } = loadModel(`
flows:
  - id: f
    steps:
      - { id: a, effect: money.charged }
      - { id: b, effect: { id: pago.recibido } }
      - { id: c, effect: email.sent }
`);
    assert.deepEqual(model.flows[0]?.steps.map((s) => s.effect?.money), [true, true, false]);
  });

  it('strips control characters from text', () => {
    const { model } = loadModel('system: { name: "Shop\\u001b[31m" }\nflows: [{ id: f, steps: [a] }]');
    assert.equal(model.name, 'Shop[31m');
  });

  it('rejects an empty model', () => {
    assert.throws(() => loadModel(''), ModelError);
    assert.throws(() => loadModel('system: { name: x }'), /describes nothing/);
  });
});
