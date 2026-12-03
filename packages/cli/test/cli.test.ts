import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '@missing-layer/cli';

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const tmp = mkdtempSync(join(tmpdir(), 'missing-layer-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

async function cli(args: string[], cwd = root, env: Record<string, string> = {}): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await run(args, {
    stdout: (t) => {
      out += t;
    },
    stderr: (t) => {
      err += t;
    },
    env,
    cwd,
    isTTY: false,
    columns: 100,
  });
  return { code, out, err };
}

describe('missing-layer CLI', () => {
  it('analyze prints a text report', async () => {
    const r = await cli(['analyze', 'examples/shop.yaml']);
    assert.equal(r.code, 0);
    assert.match(r.out, /Design completeness/);
    assert.match(r.out, /No defined response when “Reserve stock” fails/);
  });

  it('analyze in Spanish', async () => {
    const r = await cli(['analyze', 'examples/suscripciones.yaml', '--lang', 'es', '--limit', '3']);
    assert.equal(r.code, 0);
    assert.match(r.out, /Completitud del diseño/);
  });

  it('--fail-on turns gaps into exit code 1', async () => {
    assert.equal((await cli(['analyze', 'examples/shop.yaml', '--fail-on', 'critical'])).code, 1);
    assert.equal((await cli(['analyze', 'examples/shop-fixed.yaml', '--fail-on', 'low'])).code, 0);
  });

  it('writes json, html, markdown and sarif files', async () => {
    for (const ext of ['json', 'html', 'md', 'sarif']) {
      const out = join(tmp, `report.${ext}`);
      const r = await cli(['analyze', 'examples/shop.yaml', '--out', out]);
      assert.equal(r.code, 0, r.err);
      assert.match(r.out, /Report written to/);
      const content = readFileSync(out, 'utf8');
      if (ext === 'json') assert.equal(JSON.parse(content).model.name, 'Northwind Shop');
      if (ext === 'sarif') assert.equal(JSON.parse(content).version, '2.1.0');
      if (ext === 'html') assert.match(content, /^<!doctype html>/);
      if (ext === 'md') assert.match(content, /^## The Missing Layer/);
    }
  });

  it('refuses to overwrite the model with the report', async () => {
    const r = await cli(['analyze', 'examples/shop.yaml', '--out', 'examples/shop.yaml', '--format', 'json']);
    assert.equal(r.code, 2);
    assert.match(r.err, /Refusing to overwrite/);
  });

  it('reports model errors with lines and exit code 2', async () => {
    const bad = join(tmp, 'bad.yaml');
    writeFileSync(bad, 'flows:\n  - id: f\n    steps:\n      - { id: a, kind: magic }\n');
    const r = await cli(['validate', bad]);
    assert.equal(r.code, 2);
    assert.match(r.err, /line 4: Unknown step kind "magic"/);
  });

  it('validate prints counts and warnings', async () => {
    const r = await cli(['validate', 'examples/suscripciones.yaml']);
    assert.equal(r.code, 0);
    assert.match(r.out, /6 components, 4 flows/);
    assert.match(r.out, /web-limite-usuarios/);
  });

  it('scenarios lists paths, optionally for one flow and as JSON', async () => {
    const text = await cli(['scenarios', 'examples/shop.yaml', '--flow', 'checkout']);
    assert.match(text.out, /no answer\s+Create order ✓ → Charge card ✓ → Reserve stock ✗ failure/);
    const json = await cli(['scenarios', 'examples/shop.yaml', '--format', 'json']);
    assert.ok(JSON.parse(json.out).length > 5);
    assert.equal((await cli(['scenarios', 'examples/shop.yaml', '--flow', 'nope'])).code, 2);
  });

  it('sketch builds a model from one sentence and can save it', async () => {
    const file = join(tmp, 'boceto.yaml');
    const r = await cli(['sketch', 'Compra -> Pago -> Inventario -> Envío -> Confirmación', '--lang', 'es', '--write', file]);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Pago: cobra dinero/);
    assert.match(r.out, /«Inventario» falla después de que «Pago» salió bien/);
    assert.ok(existsSync(file));
    const again = await cli(['analyze', file]);
    assert.equal(again.code, 0);
    assert.equal((await cli(['sketch', 'A -> B', '--write', file])).code, 2, 'does not overwrite without --force');
  });

  it('init writes a starter model that analyzes', async () => {
    const r = await cli(['init', '--lang', 'es'], tmp);
    assert.equal(r.code, 0);
    const a = await cli(['analyze', 'sistema.yaml', '--lang', 'es'], tmp);
    assert.equal(a.code, 0, a.err);
    assert.match(a.out, /«Cobrar la tarjeta» no responde a tiempo/);
    assert.equal((await cli(['init', '--lang', 'es'], tmp)).code, 2);
    assert.equal((await cli(['init', 'system.yaml'], tmp)).code, 0);
  });

  it('compare shows closed gaps', async () => {
    const r = await cli(['compare', 'examples/shop.yaml', 'examples/shop-fixed.yaml']);
    assert.equal(r.code, 0);
    assert.match(r.out, /Closed \(\d+\)/);
    assert.match(r.out, /→ 100/);
  });

  it('explain lists detectors and explains one', async () => {
    const list = await cli(['explain']);
    assert.match(list.out, /unhandled-outcome/);
    const one = await cli(['explain', 'unverified-handoff', '--lang', 'es']);
    assert.match(one.out, /Verificaciones que faltan/);
  });

  it('loads plugins from a path and from the environment', async () => {
    const model = join(tmp, 'pii.yaml');
    writeFileSync(model, 'entities:\n  - { id: customer, states: [active, closed], terminal: [closed], tags: [pii] }\nflows: [{ id: f, owner: t, steps: [a] }]\n');
    const r = await cli(['analyze', model, '--plugin', './examples/plugins/personal-data.mjs']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /holds personal data and can never be erased/);
    const env = await cli(['analyze', model], root, { MISSING_LAYER_PLUGINS: './examples/plugins/personal-data.mjs' });
    assert.match(env.out, /personal-data-without-erasure/);
  });

  it('usage errors exit with 2', async () => {
    assert.equal((await cli([])).code, 2);
    assert.equal((await cli(['frobnicate'])).code, 2);
    assert.equal((await cli(['analyze'])).code, 2);
    assert.equal((await cli(['analyze', 'examples/shop.yaml', '--format', 'pdf'])).code, 2);
    assert.equal((await cli(['analyze', 'examples/shop.yaml', '--bogus'])).code, 2);
    assert.equal((await cli(['analyze', 'missing.yaml'])).code, 2);
    assert.equal((await cli(['--version'])).out.trim(), JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version);
  });
});
