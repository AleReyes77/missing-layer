// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.
import type { Gap, Report, SourceRef } from '../types.js';

/** HTML-escapes text (also safe inside attributes). */
export function esc(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escapes Markdown control characters in inline text. */
export function md(text: unknown): string {
  return String(text ?? '')
    .replace(/[\\`*_{}[\]()#+!|<>]/g, (c) => `\\${c}`)
    .replace(/\n/g, ' ');
}

/** `shop.yaml:42` for a location, or the model path when the line is unknown. */
export function where(report: Report, ref: SourceRef | undefined): string {
  if (!ref) return report.model.source ?? '';
  const file = report.model.source ?? 'model';
  return ref.line ? `${file}:${ref.line}` : `${file} (${ref.path || 'root'})`;
}

export function firstLocation(report: Report, gap: Gap): string {
  return where(report, gap.locations[0]);
}

/** Word-wraps text to `width` columns, indenting continuation lines. */
export function wrap(text: string, width: number, indent = ''): string {
  const max = Math.max(20, width - indent.length);
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      if (line && line.length + 1 + word.length > max) {
        out.push(indent + line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    out.push(indent + line);
  }
  return out.join('\n');
}

export function bar(ratio: number, width: number): string {
  const r = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const full = Math.round(r * width);
  return '█'.repeat(full) + '░'.repeat(width - full);
}

export function pct(done: number, total: number): string {
  return total === 0 ? '—' : `${Math.round((100 * done) / total)}%`;
}
