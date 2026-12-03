import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  analyze,
  analyzeText,
  BUILT_IN_DETECTORS,
  compareReports,
  gapsAtOrAbove,
  loadModel,
  normalizeModel,
  parseYaml,
  simulate,
  sketch,
  slug,
  splitSketch,
  toYaml,
  type MissingLayerPlugin,
  type Report,
} from '@missing-layer/core';

const example = (name: string): string => readFileSync(new URL(`../../../examples/${name}`, import.meta.url), 'utf8');
const run = (yaml: string, lang: 'en' | 'es' = 'en'): Report => analyzeText(yaml, { lang, now: new Date('2026-01-01T00:00:00Z') });
const ids = (r: Report): string[] => r.gaps.filter((g) => !g.accepted).map((g) => g.id);
const has = (r: Report, id: string): boolean => ids(r).includes(id);

/** The example from the idea: payment succeeds, the inventory reservation fails, nobody designed the answer. */
const PURCHASE = `
components:
  - { id: shop, kind: service, owner: team }
  - { id: payments, kind: external, owner: team }
  - { id: inventory, kind: service, owner: team }
flows:
  - id: purchase
    owner: team
    entry: shop
    steps:
      - id: charge
        action: Payment
        component: payments
        outcomes: [success, failure]
        effect: { id: money.charged, undo: Refund }
        on: { failure: abort }
      - id: reserve
        action: Reserve inventory
        component: inventory
`;

describe('scenarios', () => {
  it('walks every outcome and classifies each path', () => {
    const { model } = loadModel(PURCHASE);
    const { scenarios } = simulate(model);
    const summary = scenarios.map((s) => `${s.path.map((p) => `${p.step}:${p.outcome}`).join('>')}=${s.verdict}`);
    assert.deepEqual(summary, ['charge:success>reserve:success=handled', 'charge:success>reserve:failure=unhandled', 'charge:failure=handled']);
    assert.deepEqual(scenarios[1]?.dangling, ['money.charged']);
  });

  it('marks abort after a side effect as inconsistent and compensate as handled', () => {
    const abort = simulate(loadModel(PURCHASE.replace('component: inventory', 'component: inventory\n        on: { failure: abort }')).model);
    assert.equal(abort.scenarios[1]?.verdict, 'inconsistent');
    const comp = simulate(loadModel(PURCHASE.replace('component: inventory', 'component: inventory\n        on: { failure: compensate }')).model);
    assert.equal(comp.scenarios[1]?.verdict, 'handled');
  });

  it('marks retries without a limit as unbounded and goto loops as unbounded', () => {
    const retry = simulate(loadModel(PURCHASE.replace('component: inventory', 'component: inventory\n        on: { failure: retry }')).model);
    assert.equal(retry.scenarios[1]?.verdict, 'unbounded');
    const loop = simulate(loadModel(PURCHASE.replace('component: inventory', 'component: inventory\n        on: { failure: goto charge }')).model);
    assert.ok(loop.scenarios.some((s) => s.verdict === 'unbounded'));
  });

  it('marks an entity left in an in-between state as stuck', () => {
    const { model } = loadModel(`
entities: [{ id: o, states: [new, paid, failed], terminal: [paid, failed] }]
flows:
  - id: f
    entity: o
    steps:
      - { id: a, kind: call, set: paid, on: { failure: abort } }
`);
    const { scenarios } = simulate(model);
    assert.equal(scenarios[1]?.verdict, 'stuck');
    assert.equal(scenarios[1]?.endState, 'new');
  });
});

describe('detectors', () => {
  it('finds the gap from the idea: payment succeeded, inventory failed, no procedure', () => {
    const report = run(PURCHASE);
    const gap = report.gaps.find((g) => g.id === 'unhandled-outcome:purchase/reserve/failure');
    assert.ok(gap, ids(report).join('\n'));
    assert.equal(gap.severity, 'critical');
    assert.match(gap.title, /No defined response when “Reserve inventory” fails after “Payment” succeeded/);
    assert.match(gap.suggestion, /compensate/);
    assert.match(gap.suggestion, /Refund/);
    assert.equal(gap.locations[0]?.line, 17);
  });

  it('finds the missing verification between payment and shipping', () => {
    const report = run(`
components:
  - { id: shop, owner: t }
  - { id: payments, kind: external, owner: t }
  - { id: shipping, kind: external, owner: t }
flows:
  - id: buy
    owner: t
    entry: shop
    steps:
      - { id: pay, component: payments, effect: money.charged, on: { failure: abort, timeout: abort } }
      - { id: ship, component: shipping, effect: shipment.registered, on: { failure: compensate, timeout: compensate } }
`);
    assert.ok(has(report, 'unverified-handoff:money.charged=>shipment.registered'));
    const fixed = run(`
components:
  - { id: shop, owner: t }
  - { id: payments, kind: external, owner: t }
  - { id: shipping, kind: external, owner: t }
flows:
  - id: buy
    owner: t
    entry: shop
    steps:
      - { id: pay, component: payments, effect: money.charged, on: { failure: abort, timeout: abort } }
      - { id: ship, component: shipping, effect: shipment.registered, on: { failure: compensate, timeout: compensate } }
checks:
  - { id: rec, kind: reconciliation, verifies: [money.charged, shipment.registered], alertsTo: t }
`);
    assert.ok(!has(fixed, 'unverified-handoff:money.charged=>shipment.registered'));
  });

  it('covers the seven kinds of absence', () => {
    const report = run(example('shop.yaml'));
    const expected = [
      'unhandled-outcome:checkout/reserve/failure',
      'missing-compensation:checkout/ship/timeout',
      'retry-without-idempotency:checkout/charge',
      'ambiguous-timeout:checkout/ship/timeout',
      'unguarded-compensation:money.charged',
      'dependency-without-timeout:orders->inventory',
      'dependency-without-fallback:orders->shipping',
      'unverified-handoff:money.charged=>stock.reserved',
      'unverified-invariant:paid-orders-ship',
      'silent-check:payments-dashboard',
      'unmonitored-critical-flow:cancellation',
      'stuck-after-failure:checkout/pending',
      'stuck-after-failure:checkout/shipped',
      'unbounded-wait:order/confirmed',
      'unreachable-state:order/refunded',
      'unenforced-rule:refund-approval',
      'client-only-rule:one-coupon',
      'event-without-consumer:order.confirmed',
      'event-without-producer:stock.low',
      'undeclared-dependency:orders->inventory',
      'flow-without-owner:cancellation',
      'component-without-owner:payments',
      'escalation-without-owner:cancellation/refund',
    ];
    for (const id of expected) assert.ok(has(report, id), `missing ${id}`);
    for (const c of ['response', 'recovery', 'verification', 'state', 'rule', 'connection', 'ownership'] as const) {
      assert.ok(report.summary.byCategory[c] > 0, c);
    }
    assert.ok(report.score < 50, 'critical gaps cap the score');
  });

  it('reports nothing on the fixed design', () => {
    const report = run(example('shop-fixed.yaml'));
    assert.deepEqual(ids(report), []);
    assert.equal(report.score, 100);
    assert.deepEqual(report.warnings, []);
    assert.equal(report.coverage.scenarios.handled, report.coverage.scenarios.total);
  });

  it('finds dead ends, traps and missing final states', () => {
    const report = run(`
entities:
  - id: ticket
    states: [open, waiting, looping, closed]
    terminal: [closed]
    transitions:
      - open -> waiting
      - open -> looping
      - looping -> open
  - id: draft
    states: [a, b]
    transitions: [a -> b, b -> a]
flows: [{ id: f, owner: x, steps: [s] }]
`);
    assert.ok(has(report, 'dead-end-state:ticket/waiting'));
    assert.ok(has(report, 'unreachable-state:ticket/closed'));
    assert.ok(has(report, 'missing-terminal:draft'));
  });

  it('respects accepted gaps, including wildcards, and warns about stale ones', () => {
    const report = run(`${PURCHASE}
accepted:
  - { gap: "unhandled-outcome:purchase/*", reason: Manual refunds this quarter, by: team }
  - { gap: "flow-without-owner:gone", reason: old }
`);
    const gap = report.gaps.find((g) => g.id === 'unhandled-outcome:purchase/reserve/failure');
    assert.equal(gap?.accepted?.reason, 'Manual refunds this quarter');
    assert.ok(report.warnings.some((w) => /flow-without-owner:gone/.test(w)));
    assert.equal(gapsAtOrAbove(report, 'critical').length, 0);
  });

  it('can run only some kinds of detectors', () => {
    const report = analyzeText(example('shop.yaml'), { categories: ['ownership'] });
    assert.ok(report.gaps.length > 0);
    assert.ok(report.gaps.every((g) => g.category === 'ownership'));
  });

  it('every built-in detector has a unique id and both languages', () => {
    const seen = new Set<string>();
    for (const d of BUILT_IN_DETECTORS) {
      assert.ok(!seen.has(d.id), d.id);
      seen.add(d.id);
      assert.ok(d.summary.en.length > 20 && d.summary.es.length > 20, d.id);
    }
    assert.ok(BUILT_IN_DETECTORS.length >= 25);
    const docs = readFileSync(new URL('../../../docs/DETECTORS.md', import.meta.url), 'utf8');
    for (const d of BUILT_IN_DETECTORS) assert.ok(docs.includes(`### ${d.id}`), `docs/DETECTORS.md documents ${d.id}`);
  });

  it('speaks Spanish', () => {
    const report = run(example('suscripciones.yaml'), 'es');
    assert.ok(report.gaps.length > 10);
    const gap = report.gaps.find((g) => g.id === 'unhandled-outcome:fin-de-prueba/factura/failure');
    assert.match(gap?.title ?? '', /No hay respuesta definida cuando «Emitir la factura» falla después de que «Cobrar el primer mes» salió bien/);
    assert.ok(has(report, 'retry-without-exit:renovacion/cobro-mensual/timeout'));
    assert.ok(has(report, 'unbounded-wait:suscripcion/pago_pendiente'));
  });
});

describe('plugins', () => {
  const plugin: MissingLayerPlugin = {
    name: 'test',
    detectors: [
      {
        id: 'no-flow-named-x',
        category: 'connection',
        summary: { en: 'Test detector for plugins.', es: 'Detector de prueba para plugins.' },
        detect: (ctx) => ctx.model.flows.map((f) => ({ key: f.id, category: 'connection', severity: 'low', title: 'T', explanation: 'E', suggestion: 'S', subject: f.name })),
      },
      {
        id: 'broken',
        category: 'rule',
        summary: { en: 'A detector that throws.', es: 'Un detector que falla.' },
        detect: () => {
          throw new Error('boom');
        },
      },
    ],
    transformReport: (report) => ({ ...report, warnings: [...report.warnings, 'transformed'] }),
  };

  it('runs plugin detectors and survives a failing one', () => {
    const { model } = loadModel(PURCHASE);
    const report = analyze(model, { plugins: [plugin] });
    assert.ok(report.gaps.some((g) => g.id === 'no-flow-named-x:purchase'));
    assert.ok(report.warnings.some((w) => /Detector "broken" failed/.test(w)));
    assert.ok(report.warnings.includes('transformed'));
  });
});

describe('compare and sketch', () => {
  it('compares a design before and after', () => {
    const cmp = compareReports(run(example('shop.yaml')), run(example('shop-fixed.yaml')));
    assert.equal(cmp.after.open, 0);
    assert.equal(cmp.opened.length, 0);
    assert.equal(cmp.closed.length, cmp.before.open);
    assert.ok(cmp.after.score > cmp.before.score);
  });

  it('turns the sentence from the idea into a model that shows what is missing', () => {
    const result = sketch('Compra -> Pago -> Inventario -> Envío -> Confirmación', 'es');
    const yaml = toYaml(result.model);
    const { model } = normalizeModel(parseYaml(yaml).value);
    assert.deepEqual(model.flows[0]?.steps.map((s) => s.component), ['store', 'payments', 'inventory', 'shipping', 'notifications']);
    const report = analyze(model, { lang: 'es' });
    const gap = report.gaps.find((g) => g.id === 'unhandled-outcome:main/inventario/failure');
    assert.equal(gap?.severity, 'critical');
    assert.match(gap?.title ?? '', /«Inventario» falla después de que «Pago» salió bien/);
    assert.equal(result.notes.length, 5);
  });

  it('stays linear on adversarial input', () => {
    const started = performance.now();
    assert.equal(slug(`${'-'.repeat(200_000)}a${'-'.repeat(200_000)}`), '');
    assert.equal(slug('--Charge the card!--'), 'charge-the-card');
    assert.deepEqual(splitSketch(`A${'\t'.repeat(200_000)}x`), ['A'], 'input is bounded to 2000 characters');
    assert.deepEqual(splitSketch(`A${' '.repeat(500)}->${'\t'.repeat(500)}B`), ['A', 'B']);
    assert.deepEqual(splitSketch('Pago y luego Envío'), ['Pago', 'Envío']);
    assert.ok(performance.now() - started < 1000);
  });

  it('splits sentences in several styles', () => {
    assert.equal(sketch('Order → Pay, Ship then Notify').model['flows'] !== undefined, true);
    assert.throws(() => sketch('   '), /Write the steps/);
  });
});
