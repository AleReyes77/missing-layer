// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/**
 * A small, strict YAML reader for system models — no dependencies.
 *
 * Supported: block mappings and sequences (including `- key: value` items and sequences at the same indentation
 * as their key), plain / single-quoted / double-quoted scalars, numbers, `true`/`false`, `null`/`~`, flow
 * collections (`[a, b]`, `{ a: 1 }`, also across lines), literal `|` and folded `>` block scalars, comments.
 * Not supported on purpose: anchors, aliases, tags, multiple documents, `yes`/`no` booleans (they turn country
 * codes and answers into booleans). JSON input is accepted as well.
 *
 * Every mapping key and sequence item records its line, so findings can point to `model.yaml:42`.
 */
import { ModelError } from './errors.js';

export const YAML_LIMITS = {
  /** Maximum characters in a model file. */
  chars: 2_000_000,
  /** Maximum nesting depth. */
  depth: 64,
  /** Maximum values in a document. */
  nodes: 200_000,
} as const;

export interface ParsedDocument {
  value: unknown;
  /** Model path (`flows[0].steps[2].on`) → 1-based line. */
  lines: Map<string, number>;
}

interface Line {
  indent: number;
  text: string;
  num: number;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BLOCK_SCALAR = /^[|>][-+]?$/;
const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;

function fail(line: number | undefined, message: string): never {
  throw new ModelError([{ message, line }]);
}

/** Opening quote: only at the start of a token, so the apostrophe in `don't` is plain text. */
function opensQuote(text: string, i: number): boolean {
  if (i === 0) return true;
  return /[\s[{,:]/.test(text[i - 1] ?? ' ');
}

/** Index of the closing quote of the quoted string that starts at `start`, or -1. */
function quoteEnd(text: string, start: number): number {
  const q = text[start];
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i];
    if (q === '"' && c === '\\') {
      i++;
      continue;
    }
    if (c === q) {
      if (q === "'" && text[i + 1] === "'") {
        i++;
        continue;
      }
      return i;
    }
  }
  return -1;
}

/** Removes a trailing `# comment`, respecting quotes. */
function stripComment(raw: string): string {
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if ((c === '"' || c === "'") && opensQuote(raw, i)) {
      const end = quoteEnd(raw, i);
      if (end < 0) return raw;
      i = end;
      continue;
    }
    if (c === '#' && (i === 0 || /\s/.test(raw[i - 1] ?? ''))) return raw.slice(0, i).trimEnd();
  }
  return raw.trimEnd();
}

/** Bracket balance of a flow collection, ignoring quoted text. */
function balanced(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ((c === '"' || c === "'") && opensQuote(text, i)) {
      const end = quoteEnd(text, i);
      if (end < 0) return false;
      i = end;
    } else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
  }
  return depth <= 0;
}

function unescapeDouble(body: string, line: number | undefined): string {
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const n = body[++i];
    switch (n) {
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'r': out += '\r'; break;
      case '0': out += '\0'; break;
      case '"': out += '"'; break;
      case '\\': out += '\\'; break;
      case '/': out += '/'; break;
      case ' ': out += ' '; break;
      case 'x':
      case 'u': {
        const len = n === 'x' ? 2 : 4;
        const hex = body.slice(i + 1, i + 1 + len);
        if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== len) fail(line, `Invalid escape \\${n}${hex}`);
        out += String.fromCharCode(Number.parseInt(hex, 16));
        i += len;
        break;
      }
      default:
        fail(line, `Unknown escape \\${n ?? ''}`);
    }
  }
  return out;
}

function unquote(token: string, line: number | undefined): string {
  if (token.startsWith('"')) return unescapeDouble(token.slice(1, -1), line);
  return token.slice(1, -1).replace(/''/g, "'");
}

/** A scalar on its own: quoted string, null, boolean, number or plain text. */
function scalar(text: string, line: number | undefined): unknown {
  const first = text[0];
  if (first === '"' || first === "'") {
    const end = quoteEnd(text, 0);
    if (end < 0) fail(line, 'Unterminated quoted string');
    if (end !== text.length - 1) fail(line, `Unexpected text after quoted string: ${text.slice(end + 1).trim()}`);
    return unquote(text, line);
  }
  if (first === '&' || first === '*' || first === '!') fail(line, 'Anchors, aliases and tags are not supported');
  if (text === '~' || /^(?:null|Null|NULL)$/.test(text)) return null;
  if (/^(?:true|True|TRUE)$/.test(text)) return true;
  if (/^(?:false|False|FALSE)$/.test(text)) return false;
  if (NUMBER.test(text)) return Number(text);
  return text;
}

/** Splits `key: rest`. Returns undefined when the text is not a mapping entry. */
function splitKey(text: string, line: number | undefined): { key: string; rest: string } | undefined {
  const first = text[0];
  if (first === '[' || first === '{') return undefined;
  if (first === '"' || first === "'") {
    const end = quoteEnd(text, 0);
    if (end < 0) return undefined;
    let i = end + 1;
    while (text[i] === ' ') i++;
    if (text[i] !== ':' || (i + 1 < text.length && text[i + 1] !== ' ')) return undefined;
    return { key: unquote(text.slice(0, end + 1), line), rest: text.slice(i + 1).trim() };
  }
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ':' && (i + 1 === text.length || text[i + 1] === ' ')) {
      return { key: text.slice(0, i).trim(), rest: text.slice(i + 1).trim() };
    }
  }
  return undefined;
}

const isSeqItem = (text: string): boolean => text === '-' || text.startsWith('- ');

class Parser {
  readonly lines: Line[] = [];
  readonly map = new Map<string, number>();
  private readonly raw: string[];
  private i = 0;
  private nodes = 0;

  constructor(raw: string[]) {
    this.raw = raw;
    let started = false;
    raw.forEach((rawLine, idx) => {
      const num = idx + 1;
      const lead = /^[ \t]*/.exec(rawLine)?.[0] ?? '';
      const stripped = stripComment(rawLine);
      const text = stripped.trim();
      if (text === '') return;
      if (lead.includes('\t')) fail(num, 'Tabs are not allowed for indentation; use spaces');
      if (text.startsWith('%')) return; // directive
      if (text === '---') {
        if (started) fail(num, 'Only one YAML document per file is supported');
        return;
      }
      if (text === '...') return;
      started = true;
      this.lines.push({ indent: lead.length, text, num });
    });
  }

  private count(line: number | undefined, depth: number): void {
    this.nodes += 1;
    if (this.nodes > YAML_LIMITS.nodes) fail(line, `Too many values (limit ${YAML_LIMITS.nodes})`);
    if (depth > YAML_LIMITS.depth) fail(line, `Nesting too deep (limit ${YAML_LIMITS.depth})`);
  }

  document(): unknown {
    const first = this.lines[0];
    if (!first) return null;
    const value = this.block(first.indent, '', 0);
    const rest = this.lines[this.i];
    if (rest) fail(rest.num, 'Unexpected indentation or content');
    return value;
  }

  private block(indent: number, path: string, depth: number): unknown {
    const line = this.lines[this.i];
    if (!line) return null;
    if (isSeqItem(line.text)) return this.sequence(indent, path, depth);
    if (splitKey(line.text, line.num)) return this.mapping(indent, path, depth);
    this.i++;
    return this.inline(line.text, line, path, indent, depth);
  }

  private mapping(indent: number, path: string, depth: number): Record<string, unknown> {
    this.count(this.lines[this.i]?.num, depth);
    const obj: Record<string, unknown> = {};
    while (this.i < this.lines.length) {
      const line = this.lines[this.i] as Line;
      if (line.indent < indent) break;
      if (line.indent > indent) fail(line.num, 'Unexpected indentation');
      if (isSeqItem(line.text)) break;
      const kv = splitKey(line.text, line.num);
      if (!kv) fail(line.num, `Expected "key: value" but found: ${line.text.slice(0, 60)}`);
      if (kv.key === '') fail(line.num, 'Empty key');
      if (FORBIDDEN_KEYS.has(kv.key)) fail(line.num, `Key "${kv.key}" is not allowed`);
      if (Object.hasOwn(obj, kv.key)) fail(line.num, `Duplicate key "${kv.key}"`);
      const childPath = path ? `${path}.${kv.key}` : kv.key;
      this.map.set(childPath, line.num);
      this.i++;
      obj[kv.key] = this.afterKey(kv.rest, line, indent, childPath, depth + 1);
    }
    return obj;
  }

  private afterKey(rest: string, line: Line, indent: number, path: string, depth: number): unknown {
    if (rest === '') {
      const next = this.lines[this.i];
      if (next && next.indent > indent) return this.block(next.indent, path, depth);
      if (next && next.indent === indent && isSeqItem(next.text)) return this.sequence(indent, path, depth);
      return null;
    }
    if (BLOCK_SCALAR.test(rest)) return this.blockScalar(rest, line, indent);
    return this.inline(rest, line, path, indent, depth);
  }

  private sequence(indent: number, path: string, depth: number): unknown[] {
    this.count(this.lines[this.i]?.num, depth);
    const arr: unknown[] = [];
    while (this.i < this.lines.length) {
      const line = this.lines[this.i] as Line;
      if (line.indent < indent) break;
      if (line.indent > indent) fail(line.num, 'Unexpected indentation');
      if (!isSeqItem(line.text)) break;
      const childPath = `${path}[${arr.length}]`;
      this.map.set(childPath, line.num);
      const rest = line.text === '-' ? '' : line.text.slice(2);
      const value = rest.trimStart();
      if (value === '') {
        this.i++;
        const next = this.lines[this.i];
        arr.push(next && next.indent > indent ? this.block(next.indent, childPath, depth + 1) : null);
        continue;
      }
      const column = line.indent + 2 + (rest.length - value.length);
      if (isSeqItem(value) || splitKey(value, line.num)) {
        // A structure that starts on the dash line: re-read it as if it began at its own column.
        this.lines[this.i] = { indent: column, text: value, num: line.num };
        arr.push(this.block(column, childPath, depth + 1));
        continue;
      }
      this.i++;
      if (BLOCK_SCALAR.test(value)) arr.push(this.blockScalar(value, line, indent));
      else arr.push(this.inline(value, line, childPath, indent, depth + 1));
    }
    return arr;
  }

  private blockScalar(header: string, line: Line, parentIndent: number): string {
    const folded = header.startsWith('>');
    const chomp = header[1];
    let r = line.num; // index of the next raw line
    const content: string[] = [];
    let blockIndent = -1;
    while (r < this.raw.length) {
      const rawLine = this.raw[r] as string;
      if (rawLine.trim() === '') {
        content.push('');
        r++;
        continue;
      }
      const ind = rawLine.length - rawLine.trimStart().length;
      if (ind <= parentIndent) break;
      if (blockIndent < 0) blockIndent = ind;
      if (ind < blockIndent) break;
      content.push(rawLine.slice(blockIndent).trimEnd());
      r++;
    }
    let trailing = 0;
    while (content.length > 0 && content[content.length - 1] === '') {
      content.pop();
      trailing++;
    }
    // Skip the lines consumed as block content.
    while (this.i < this.lines.length && (this.lines[this.i] as Line).num <= r - trailing) this.i++;
    let text: string;
    if (folded) {
      text = '';
      for (const l of content) {
        if (l === '') text += '\n';
        else if (text === '' || text.endsWith('\n')) text += l;
        else text += ` ${l}`;
      }
    } else {
      text = content.join('\n');
    }
    if (chomp === '-' || text === '') return text;
    if (chomp === '+') return text + '\n'.repeat(trailing + 1);
    return `${text}\n`;
  }

  private inline(text: string, line: Line, path: string, indent: number, depth: number): unknown {
    if (text.startsWith('[') || text.startsWith('{')) {
      let src = text;
      // A collection may continue on more-indented lines; its closing bracket may sit at the key's indentation.
      while (!balanced(src) && this.i < this.lines.length && ((this.lines[this.i] as Line).indent > indent || /^[\]}]/.test((this.lines[this.i] as Line).text))) {
        src += ` ${(this.lines[this.i] as Line).text}`;
        this.i++;
      }
      const flow = new FlowReader(src, line.num, this.map, (d) => this.count(line.num, depth + d));
      const value = flow.value(path);
      flow.end();
      return value;
    }
    this.count(line.num, depth);
    let joined = text;
    const plain = !text.startsWith('"') && !text.startsWith("'");
    // Plain scalars may continue on more-indented lines.
    while (plain && this.i < this.lines.length) {
      const next = this.lines[this.i] as Line;
      if (next.indent <= indent || isSeqItem(next.text) || splitKey(next.text, next.num)) break;
      joined += ` ${next.text}`;
      this.i++;
    }
    return scalar(joined, line.num);
  }
}

/** Reads `[...]` and `{...}` collections. */
class FlowReader {
  private pos = 0;
  private readonly s: string;
  private readonly line: number;
  private readonly lines: Map<string, number>;
  private readonly tick: (depth: number) => void;
  private depth = 0;

  constructor(s: string, line: number, lines: Map<string, number>, tick: (depth: number) => void) {
    this.s = s;
    this.line = line;
    this.lines = lines;
    this.tick = tick;
  }

  private ws(): void {
    while (this.s[this.pos] === ' ') this.pos++;
  }

  private expect(c: string): void {
    this.ws();
    if (this.s[this.pos] !== c) fail(this.line, `Expected "${c}" in flow collection near: ${this.s.slice(this.pos, this.pos + 20)}`);
    this.pos++;
  }

  end(): void {
    this.ws();
    if (this.pos < this.s.length) fail(this.line, `Unexpected text after flow collection: ${this.s.slice(this.pos, this.pos + 20)}`);
  }

  value(path: string): unknown {
    this.ws();
    const c = this.s[this.pos];
    this.tick(this.depth);
    if (c === '[') return this.list(path);
    if (c === '{') return this.object(path);
    if (c === '"' || c === "'") {
      const end = quoteEnd(this.s, this.pos);
      if (end < 0) fail(this.line, 'Unterminated quoted string');
      const token = this.s.slice(this.pos, end + 1);
      this.pos = end + 1;
      return unquote(token, this.line);
    }
    const start = this.pos;
    while (this.pos < this.s.length && !',]}'.includes(this.s[this.pos] as string)) this.pos++;
    const token = this.s.slice(start, this.pos).trim();
    if (token === '') return null;
    return scalar(token, this.line);
  }

  private list(path: string): unknown[] {
    this.depth++;
    this.pos++; // [
    const arr: unknown[] = [];
    this.ws();
    if (this.s[this.pos] === ']') {
      this.pos++;
      this.depth--;
      return arr;
    }
    for (;;) {
      const childPath = `${path}[${arr.length}]`;
      this.lines.set(childPath, this.line);
      arr.push(this.value(childPath));
      this.ws();
      const c = this.s[this.pos];
      if (c === ',') {
        this.pos++;
        this.ws();
        if (this.s[this.pos] === ']') {
          this.pos++;
          break;
        }
        continue;
      }
      if (c === ']') {
        this.pos++;
        break;
      }
      fail(this.line, 'Expected "," or "]" in flow sequence');
    }
    this.depth--;
    return arr;
  }

  private key(): string {
    this.ws();
    const c = this.s[this.pos];
    if (c === '"' || c === "'") {
      const end = quoteEnd(this.s, this.pos);
      if (end < 0) fail(this.line, 'Unterminated quoted key');
      const token = this.s.slice(this.pos, end + 1);
      this.pos = end + 1;
      return unquote(token, this.line);
    }
    const start = this.pos;
    while (this.pos < this.s.length) {
      const ch = this.s[this.pos];
      if (ch === ':' && /[\s,}]/.test(this.s[this.pos + 1] ?? ' ')) break;
      if (ch === ',' || ch === '}') break;
      this.pos++;
    }
    return this.s.slice(start, this.pos).trim();
  }

  private object(path: string): Record<string, unknown> {
    this.depth++;
    this.pos++; // {
    const obj: Record<string, unknown> = {};
    this.ws();
    if (this.s[this.pos] === '}') {
      this.pos++;
      this.depth--;
      return obj;
    }
    for (;;) {
      const key = this.key();
      if (key === '') fail(this.line, 'Empty key in flow mapping');
      if (FORBIDDEN_KEYS.has(key)) fail(this.line, `Key "${key}" is not allowed`);
      if (Object.hasOwn(obj, key)) fail(this.line, `Duplicate key "${key}"`);
      this.ws();
      const childPath = path ? `${path}.${key}` : key;
      this.lines.set(childPath, this.line);
      if (this.s[this.pos] === ':') {
        this.pos++;
        this.ws();
        const next = this.s[this.pos];
        obj[key] = next === ',' || next === '}' ? null : this.value(childPath);
      } else {
        obj[key] = null;
      }
      this.ws();
      const c = this.s[this.pos];
      if (c === ',') {
        this.pos++;
        this.ws();
        if (this.s[this.pos] === '}') {
          this.pos++;
          break;
        }
        continue;
      }
      if (c === '}') {
        this.pos++;
        break;
      }
      fail(this.line, 'Expected "," or "}" in flow mapping');
    }
    this.depth--;
    return obj;
  }
}

/** Parses a YAML (subset) or JSON document. Throws {@link ModelError} with the line of the first problem. */
export function parseYaml(source: string): ParsedDocument {
  if (source.length > YAML_LIMITS.chars) fail(undefined, `Model file too large (limit ${YAML_LIMITS.chars} characters)`);
  const text = source.replace(/^﻿/, '');
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return { value: JSON.parse(text), lines: new Map() };
    } catch {
      // Not JSON: read it as a YAML flow collection below (that reports the line of the problem).
    }
  }
  const parser = new Parser(text.split(/\r?\n/));
  const value = parser.document();
  return { value, lines: parser.map };
}

// ───────────────────────────── Writing ─────────────────────────────

const NEEDS_QUOTES = /^[\s\-?:,[\]{}#&*!|>'"%@`]|[\s]$|: | #|^$|\n/;

function yamlScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  const text = String(value);
  if (NEEDS_QUOTES.test(text) || NUMBER.test(text) || /^(?:true|false|null|~|yes|no|on|off)$/i.test(text)) {
    return JSON.stringify(text);
  }
  return text;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isScalar = (v: unknown): boolean => v === null || v === undefined || typeof v !== 'object';

function writeValue(value: unknown, indent: number, out: string[]): void {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isPlainObject(item) && Object.keys(item).length > 0) {
        const lines: string[] = [];
        writeValue(item, indent + 2, lines);
        const first = lines[0] ?? '';
        lines[0] = `${pad}- ${first.slice(indent + 2)}`;
        out.push(...lines);
      } else if (Array.isArray(item) && item.length > 0) {
        out.push(`${pad}-`);
        writeValue(item, indent + 2, out);
      } else {
        out.push(`${pad}- ${inlineValue(item)}`);
      }
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, v] of Object.entries(value)) {
      if (v === undefined) continue;
      const k = yamlScalar(key);
      if (isScalar(v) || (Array.isArray(v) && (v.length === 0 || (v.every(isScalar) && inlineValue(v).length <= 60))) || (isPlainObject(v) && Object.keys(v).length === 0)) {
        out.push(`${pad}${k}: ${inlineValue(v)}`);
      } else {
        out.push(`${pad}${k}:`);
        writeValue(v, indent + 2, out);
      }
    }
    return;
  }
  out.push(`${pad}${yamlScalar(value)}`);
}

function inlineValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inlineValue).join(', ')}]`;
  if (isPlainObject(value)) return `{ ${Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${yamlScalar(k)}: ${inlineValue(v)}`).join(', ')} }`;
  return yamlScalar(value);
}

/** Serializes plain data as block YAML that {@link parseYaml} reads back identically. */
export function toYaml(value: unknown): string {
  const out: string[] = [];
  writeValue(value, 0, out);
  return `${out.join('\n')}\n`;
}
