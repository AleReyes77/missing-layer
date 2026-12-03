import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ModelError, parseYaml, toYaml } from '@missing-layer/core';

const parse = (text: string): unknown => parseYaml(text).value;

describe('YAML reader', () => {
  it('reads nested mappings, sequences and scalars', () => {
    const doc = parse(`
system:
  name: Shop   # trailing comment
  version: 2
flags: [a, "b, c", 'd''s']
on: true
off: false
none: ~
ratio: 0.5
`);
    assert.deepEqual(doc, {
      system: { name: 'Shop', version: 2 },
      flags: ['a', 'b, c', "d's"],
      on: true,
      off: false,
      none: null,
      ratio: 0.5,
    });
  });

  it('reads "- key: value" items and sequences at the same indentation as their key', () => {
    const doc = parse(`
steps:
- id: a
  on:
    failure: abort
- id: b
  outcomes:
    - success
    - failure
`);
    assert.deepEqual(doc, { steps: [{ id: 'a', on: { failure: 'abort' } }, { id: 'b', outcomes: ['success', 'failure'] }] });
  });

  it('reads flow mappings, including across lines', () => {
    const doc = parse(`
effect: { id: money.charged, undo: Refund payment, money: true }
retry: {
  max: 3,
  then: { do: escalate, notify: ops },
}
`);
    assert.deepEqual(doc, {
      effect: { id: 'money.charged', undo: 'Refund payment', money: true },
      retry: { max: 3, then: { do: 'escalate', notify: 'ops' } },
    });
  });

  it('keeps apostrophes and URLs in plain text and strips real comments', () => {
    const doc = parse(`statement: Don't ship twice # note\nurl: https://example.com/a#b\ntime: 12:30`);
    assert.deepEqual(doc, { statement: "Don't ship twice", url: 'https://example.com/a#b', time: '12:30' });
  });

  it('reads literal and folded block scalars and multi-line plain text', () => {
    const doc = parse(`
literal: |
  line one
  # not a comment
folded: >-
  one
  two
plain: a long
  sentence
`) as Record<string, string>;
    assert.equal(doc['literal'], 'line one\n# not a comment\n');
    assert.equal(doc['folded'], 'one two');
    assert.equal(doc['plain'], 'a long sentence');
  });

  it('decodes double-quoted escapes', () => {
    assert.deepEqual(parse(`a: "tab\\there \\u00e9 \\"q\\""`), { a: 'tab\there é "q"' });
  });

  it('records the line of every key and item', () => {
    const { lines } = parseYaml(`system:\n  name: X\nflows:\n  - id: a\n    steps:\n      - id: s1\n`);
    assert.equal(lines.get('system.name'), 2);
    assert.equal(lines.get('flows[0]'), 4);
    assert.equal(lines.get('flows[0].steps[0].id'), 6);
  });

  it('accepts JSON', () => {
    assert.deepEqual(parse('{"system": {"name": "J"}, "flows": []}'), { system: { name: 'J' }, flows: [] });
  });

  it('rejects what it does not support, with the line', () => {
    const cases: Array<[string, RegExp, number | undefined]> = [
      ['a: 1\na: 2', /Duplicate key/, 2],
      ['a:\n\tb: 1', /Tabs/, 2],
      ['a: &anchor 1', /Anchors/, 1],
      ['__proto__: 1', /not allowed/, 1],
      ['a: 1\n---\nb: 2', /one YAML document/, 2],
      ['a:\n  b: 1\n    c: 2', /indentation/, 3],
      ['a: "open', /Unterminated/, 1],
    ];
    for (const [text, message, line] of cases) {
      assert.throws(() => parseYaml(text), (error: unknown) => {
        assert.ok(error instanceof ModelError, text);
        assert.match(error.message, message);
        assert.equal(error.issues[0]?.line, line);
        return true;
      });
    }
  });

  it('does not turn yes/no into booleans', () => {
    assert.deepEqual(parse('country: NO\nanswer: yes'), { country: 'NO', answer: 'yes' });
  });

  it('writes YAML that reads back identically', () => {
    const data = {
      system: { name: 'Shop: test', description: '#1 store' },
      list: ['a', 'true', '42', ''],
      flows: [{ id: 'f', steps: [{ id: 's', on: { failure: 'abort' } }, { id: 't', outcomes: ['success', 'failure'] }] }],
      empty: [],
      nested: { deep: { value: null } },
    };
    assert.deepEqual(parse(toYaml(data)), data);
  });
});
