import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { acceptedCount, analyze, gapCount, loadModel, scenariosToText, severityCount, toHtml, toMarkdown, toSarif, toText, verdictCount } from '@missing-layer/core';

const shop = readFileSync(new URL('../../../examples/shop.yaml', import.meta.url), 'utf8');

/** A model whose every text tries to inject markup, script or terminal escapes. */
const HOSTILE = `
system:
  name: "<script>alert(1)</script>"
  description: "<img src=x onerror=alert(1)>"
components:
  - { id: pay, name: "</text><script>x()</script>", kind: external }
flows:
  - id: f
    name: "\`\`\`evil"
    steps:
      - id: s
        action: "<svg onload=alert(1)>"
        component: pay
        effect: { id: money.charged, label: "\\u001b]0;pwned\\u0007<b>" }
      - { id: t, action: "x | y [link](javascript:alert(1))", kind: call }
`;

describe('renderers', () => {
  const { model, warnings } = loadModel(shop, 'examples/shop.yaml');
  const report = analyze(model, { warnings, now: new Date('2026-01-01T00:00:00Z') });

  it('text: plain when color is off, with locations and ids', () => {
    const text = toText(report, { color: false, width: 100 });
    assert.ok(!text.includes('\u001b['), 'no ANSI codes');
    assert.match(text, /examples\/shop\.yaml:\d+/);
    assert.match(text, /id: unhandled-outcome:checkout\/reserve\/failure/);
    assert.match(toText(report, { color: true }), /\u001b\[/);
  });

  it('text: the scenario list hides handled failures unless asked', () => {
    const some = scenariosToText(report);
    const all = scenariosToText(report, { all: true });
    assert.ok(all.split('\n').length > some.split('\n').length);
    assert.match(some, /no answer/);
  });

  it('markdown: escapes model text and fences snippets', () => {
    const md = toMarkdown(report);
    assert.match(md, /^## The Missing Layer — Northwind Shop/);
    assert.match(md, /```yaml/);
  });

  it('sarif: valid structure with rules, levels, lines and suppressions', () => {
    const sarif = toSarif(report) as { version: string; runs: Array<{ tool: { driver: { rules: Array<{ id: string }> } }; results: Array<Record<string, any>> }> };
    assert.equal(sarif.version, '2.1.0');
    const run = sarif.runs[0];
    assert.ok(run);
    const result = run.results.find((r) => r['partialFingerprints'].missingLayerGap === 'unhandled-outcome:checkout/reserve/failure');
    assert.equal(result?.['level'], 'error');
    assert.equal(result?.['locations'][0].physicalLocation.artifactLocation.uri, 'examples/shop.yaml');
    assert.ok(result?.['locations'][0].physicalLocation.region.startLine > 1);
    assert.ok(run.results.some((r) => Array.isArray(r['suppressions'])), 'accepted gaps are suppressed');
    for (const r of run.results) assert.equal(run.tool.driver.rules[r['ruleIndex']]?.id, r['ruleId']);
  });

  it('html: self-contained, no scripts allowed, diagrams for every flow', () => {
    const html = toHtml(report, model);
    assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
    assert.ok(!/<script/i.test(html));
    assert.ok(!/https?:\/\/(?!github\.com|json\.schemastore)/.test(html.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '')), 'no external resources');
    assert.equal((html.match(/<svg class="flow"/g) ?? []).length, model.flows.length);
    assert.match(html, /class="ghost"/, 'missing answers are drawn as ghost shapes');
  });

  it('uses singular and plural correctly in Spanish', () => {
    assert.equal(severityCount('es', 'critical', 1), '1 crítico');
    assert.equal(severityCount('es', 'critical', 3), '3 críticos');
    assert.equal(verdictCount('es', 'stuck', 5), '5 atascados');
    assert.equal(verdictCount('es', 'stuck', 1), '1 atascado');
    assert.equal(acceptedCount('es', 1), '1 aceptado');
    assert.equal(gapCount('es', 1), '1 vacío');
    assert.equal(gapCount('en', 2), '2 gaps');
    const es = analyze(model, { lang: 'es', warnings });
    const html = toHtml(es, model);
    assert.match(html, /5 atascados/);
    assert.match(html, /1 aceptado(?!s)/);
    assert.ok(html.includes('<b>3</b><span>críticos</span>'));
    assert.ok(!/1 aceptados|5 atascado(?!s)/.test(toText(es)));
  });

  it('escapes hostile model text everywhere', () => {
    const hostile = loadModel(HOSTILE);
    const r = analyze(hostile.model);
    const html = toHtml(r, hostile.model);
    assert.ok(!/<script/i.test(html));
    assert.ok(!/<svg onload/i.test(html));
    assert.ok(!/<img /i.test(html));
    assert.ok(!html.includes('\u001b'));
    const text = toText(r);
    assert.ok(!text.includes('\u001b]0;'), 'terminal escapes are removed');
    const md = toMarkdown(r);
    assert.ok(!md.includes('[link](javascript'), 'markdown links are neutralized');
    assert.ok(!md.includes('<script>'));
  });
});
