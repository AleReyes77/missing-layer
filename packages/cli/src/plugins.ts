// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/**
 * Loads plugins (`--plugin ./my-plugin.mjs`, `--plugin @company/missing-layer-premium`, or the
 * MISSING_LAYER_PLUGINS environment variable). A plugin is code that runs with your permissions: load only
 * plugins you trust.
 */
import { createRequire } from 'node:module';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CATEGORIES, type MissingLayerPlugin } from '@missing-layer/core';

function isPath(spec: string): boolean {
  return spec.startsWith('.') || isAbsolute(spec) || /^[a-zA-Z]:[\\/]/.test(spec);
}

export function validatePlugin(candidate: unknown, spec: string): MissingLayerPlugin {
  const p = candidate as Partial<MissingLayerPlugin> | undefined;
  if (!p || typeof p !== 'object' || typeof p.name !== 'string' || p.name.trim() === '') {
    throw new Error(`Plugin ${spec} must export an object with a "name"`);
  }
  if (p.detectors !== undefined && !Array.isArray(p.detectors)) throw new Error(`Plugin ${p.name}: "detectors" must be a list`);
  for (const d of p.detectors ?? []) {
    if (!d || typeof d.id !== 'string' || typeof d.detect !== 'function') throw new Error(`Plugin ${p.name}: every detector needs an "id" and a "detect" function`);
    if (!CATEGORIES.includes(d.category)) throw new Error(`Plugin ${p.name}: detector "${d.id}" has an unknown category "${String(d.category)}"`);
    if (!d.summary || typeof d.summary.en !== 'string') throw new Error(`Plugin ${p.name}: detector "${d.id}" needs a summary { en, es }`);
  }
  if (p.transformReport !== undefined && typeof p.transformReport !== 'function') throw new Error(`Plugin ${p.name}: "transformReport" must be a function`);
  return p as MissingLayerPlugin;
}

export async function loadPlugins(specs: string[], cwd: string): Promise<MissingLayerPlugin[]> {
  const plugins: MissingLayerPlugin[] = [];
  for (const spec of specs) {
    let url: string;
    if (isPath(spec)) url = pathToFileURL(resolve(cwd, spec)).href;
    else url = pathToFileURL(createRequire(join(cwd, 'noop.js')).resolve(spec)).href;
    const mod = (await import(url)) as { default?: unknown };
    plugins.push(validatePlugin(mod.default ?? mod, spec));
  }
  return plugins;
}
