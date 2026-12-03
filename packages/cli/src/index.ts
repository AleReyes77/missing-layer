// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** `missing-layer` command line. `run()` takes its I/O as parameters so it can be tested without a terminal. */
import { closeSync, fstatSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import {
  analyze,
  BUILT_IN_DETECTORS,
  CATEGORIES,
  categoryLabel,
  compareReports,
  comparisonToMarkdown,
  comparisonToText,
  gapsAtOrAbove,
  loadModel,
  ModelError,
  parseLang,
  scenariosToText,
  SEVERITIES,
  sketch,
  toHtml,
  toMarkdown,
  toSarif,
  toText,
  toYaml,
  VERSION,
  YAML_LIMITS,
  type GapCategory,
  type Lang,
  type MissingLayerPlugin,
  type Report,
  type Severity,
  type SystemModel,
} from '@missing-layer/core';
import { parseArgs, UsageError, value, values, type ParsedArgs } from './args.js';
import { loadPlugins } from './plugins.js';
import { STARTER_EN, STARTER_ES } from './templates.js';

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Record<string, string | undefined>;
  cwd: string;
  isTTY: boolean;
  columns: number;
}

export const EXIT = { ok: 0, gaps: 1, usage: 2 } as const;

const FORMATS = ['text', 'md', 'markdown', 'json', 'html', 'sarif'] as const;

function help(lang: Lang): string {
  if (lang === 'es') {
    return `The Missing Layer ${VERSION} — encuentra lo que tu sistema debería tener y nunca se construyó.

Uso:
  missing-layer analyze <modelo.yaml>       Analiza un modelo y muestra los vacíos
  missing-layer scenarios <modelo.yaml>     Lista los escenarios generados (¿y si esto falla aquí?)
  missing-layer sketch "<A -> B -> C>"      Crea un modelo desde una frase y lo analiza
  missing-layer compare <antes> <después>   Compara dos versiones del diseño
  missing-layer validate <modelo.yaml>      Solo revisa que el modelo esté bien escrito
  missing-layer init [archivo]              Escribe un modelo inicial comentado
  missing-layer explain [detector]          Explica qué busca cada detector

Opciones:
  --format text|md|json|html|sarif   Formato del informe (por defecto text)
  --out <archivo>                     Guarda el informe en un archivo
  --lang en|es                        Idioma del informe
  --fail-on critical|high|medium|low  Sale con código 1 si hay vacíos de esa gravedad o mayor (para CI)
  --only <tipo,...>                   Solo estos tipos: ${CATEGORIES.join(', ')}
  --plugin <ruta|paquete>             Carga detectores adicionales (también MISSING_LAYER_PLUGINS)
  --flow <id>                         (scenarios) solo un flujo
  --all                               Muestra todo (escenarios con respuesta, todos los vacíos)
  --verbose                           Incluye el fragmento YAML que cierra cada vacío
  --write <archivo>                   (sketch) guarda el modelo generado
  --force                             Permite sobrescribir archivos
  --no-color                          Sin colores

Códigos de salida: 0 bien · 1 vacíos sobre el umbral de --fail-on · 2 error de uso o del modelo
`;
  }
  return `The Missing Layer ${VERSION} — finds what your system should have and was never built.

Usage:
  missing-layer analyze <model.yaml>        Analyze a model and list its gaps
  missing-layer scenarios <model.yaml>      List the generated scenarios ("what if this fails here?")
  missing-layer sketch "<A -> B -> C>"      Build a model from one sentence and analyze it
  missing-layer compare <before> <after>    Compare two versions of a design
  missing-layer validate <model.yaml>       Only check that the model is well formed
  missing-layer init [file]                 Write a commented starter model
  missing-layer explain [detector]          Explain what each detector looks for

Options:
  --format text|md|json|html|sarif   Report format (default text)
  --out <file>                        Write the report to a file
  --lang en|es                        Report language
  --fail-on critical|high|medium|low  Exit with code 1 when gaps of that severity or worse are open (CI)
  --only <kind,...>                   Only these kinds: ${CATEGORIES.join(', ')}
  --plugin <path|package>             Load extra detectors (also MISSING_LAYER_PLUGINS)
  --flow <id>                         (scenarios) one flow only
  --all                               Show everything (handled scenarios, every gap)
  --verbose                           Include the YAML fragment that closes each gap
  --write <file>                      (sketch) save the generated model
  --force                             Allow overwriting files
  --no-color                          No colors

Exit codes: 0 ok · 1 gaps at or above --fail-on · 2 usage or model error
`;
}

const errorCode = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/** Reads a file through one descriptor: the size check and the read see the same file (no check-then-use race). */
function readModelFile(path: string, io: CliIO): { model: SystemModel; warnings: string[]; display: string } {
  const full = resolve(io.cwd, path);
  let fd: number;
  try {
    fd = openSync(full, 'r');
  } catch (error) {
    throw new UsageError(errorCode(error) === 'ENOENT' ? `File not found: ${path}` : `Cannot read ${path}: ${(error as Error).message}`);
  }
  let text: string;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new UsageError(`Not a file: ${path}`);
    if (stat.size > YAML_LIMITS.chars * 4) throw new UsageError(`File too large: ${path}`);
    text = readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
  const display = relative(io.cwd, full).replace(/\\/g, '/') || path;
  const { model, warnings } = loadModel(text, display);
  return { model, warnings, display };
}

/** Writes a file. Without `overwrite` the file must not exist; the check is atomic (`wx`). */
function writeNew(full: string, display: string, content: string, overwrite: boolean): void {
  try {
    writeFileSync(full, content, { flag: overwrite ? 'w' : 'wx' });
  } catch (error) {
    if (errorCode(error) === 'EEXIST') throw new UsageError(`${display} already exists (use --force to overwrite)`);
    throw error;
  }
}

function writeOut(path: string, content: string, io: CliIO, force: boolean, protect: string[] = []): string {
  const full = resolve(io.cwd, path);
  if (protect.some((p) => resolve(io.cwd, p) === full)) throw new UsageError(`Refusing to overwrite the model file ${path}`);
  // Reports may be regenerated in place; anything else (a model) needs --force.
  writeNew(full, path, content, force || /\.(html|md|json|sarif|txt)$/i.test(full));
  return full;
}

function formatOf(args: ParsedArgs): (typeof FORMATS)[number] {
  const f = (value(args, 'format') ?? (value(args, 'out')?.match(/\.(html|md|json|sarif)$/i)?.[1]?.toLowerCase() ?? 'text')) as (typeof FORMATS)[number];
  if (!FORMATS.includes(f)) throw new UsageError(`Unknown format "${f}". Use ${FORMATS.join(', ')}`);
  return f;
}

function render(report: Report, model: SystemModel, format: (typeof FORMATS)[number], args: ParsedArgs, io: CliIO, plugins: MissingLayerPlugin[]): string {
  const color = !args.flags.has('no-color') && !value(args, 'out') && (args.flags.has('color') || (io.isTTY && !io.env['NO_COLOR']));
  const limitText = value(args, 'limit');
  const limit = args.flags.has('all') ? undefined : limitText ? Number(limitText) : undefined;
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 0)) throw new UsageError('--limit needs a whole number');
  switch (format) {
    case 'json':
      return `${JSON.stringify(report, null, 2)}\n`;
    case 'sarif':
      return `${JSON.stringify(toSarif(report, plugins.flatMap((p) => p.detectors ?? [])), null, 2)}\n`;
    case 'html':
      return toHtml(report, model);
    case 'md':
    case 'markdown':
      return toMarkdown(report, limit === undefined ? {} : { limit });
    default:
      return toText(report, { color, width: io.columns, verbose: args.flags.has('verbose'), ...(limit === undefined ? {} : { limit }) });
  }
}

function categoriesOf(args: ParsedArgs): GapCategory[] | undefined {
  const only = values(args, 'only');
  if (only.length === 0) return undefined;
  for (const c of only) if (!CATEGORIES.includes(c as GapCategory)) throw new UsageError(`Unknown kind "${c}". Use ${CATEGORIES.join(', ')}`);
  return only as GapCategory[];
}

function failOn(args: ParsedArgs): Severity | undefined {
  const f = value(args, 'fail-on');
  if (f === undefined || f === 'none') return undefined;
  if (!SEVERITIES.includes(f as Severity)) throw new UsageError(`--fail-on must be one of ${SEVERITIES.join(', ')} or none`);
  return f as Severity;
}

async function pluginsOf(args: ParsedArgs, io: CliIO): Promise<MissingLayerPlugin[]> {
  const specs = [...values(args, 'plugin'), ...(io.env['MISSING_LAYER_PLUGINS'] ?? '').split(',').map((s) => s.trim()).filter(Boolean)];
  return specs.length === 0 ? [] : loadPlugins(specs, io.cwd);
}

function summaryLine(report: Report, lang: Lang, full: string, io: CliIO): string {
  const rel = relative(io.cwd, full);
  const file = rel && !rel.startsWith('..') ? rel.replace(/\\/g, '/') : full;
  const s = report.summary;
  return lang === 'es'
    ? `Informe guardado en ${file} — completitud ${report.score}/100, ${s.open} vacíos (${s.bySeverity.critical} críticos, ${s.bySeverity.high} altos).\n`
    : `Report written to ${file} — completeness ${report.score}/100, ${s.open} gaps (${s.bySeverity.critical} critical, ${s.bySeverity.high} high).\n`;
}

async function cmdAnalyze(args: ParsedArgs, io: CliIO, lang: Lang): Promise<number> {
  const file = args.positional[0];
  if (!file) throw new UsageError('Missing model file: missing-layer analyze <model.yaml>');
  const { model, warnings } = readModelFile(file, io);
  const plugins = await pluginsOf(args, io);
  const categories = categoriesOf(args);
  const report = analyze(model, { lang, plugins, warnings, ...(categories ? { categories } : {}) });
  const output = render(report, model, formatOf(args), args, io, plugins);
  const out = value(args, 'out');
  if (out) {
    const full = writeOut(out, output, io, true, [file]);
    io.stdout(summaryLine(report, lang, full, io));
  } else io.stdout(output);
  const threshold = failOn(args);
  if (threshold && gapsAtOrAbove(report, threshold).length > 0) return EXIT.gaps;
  return EXIT.ok;
}

async function cmdScenarios(args: ParsedArgs, io: CliIO, lang: Lang): Promise<number> {
  const file = args.positional[0];
  if (!file) throw new UsageError('Missing model file: missing-layer scenarios <model.yaml>');
  const { model, warnings } = readModelFile(file, io);
  const flow = value(args, 'flow');
  if (flow && !model.flows.some((f) => f.id === flow)) throw new UsageError(`Unknown flow "${flow}". Flows: ${model.flows.map((f) => f.id).join(', ')}`);
  const report = analyze(model, { lang, warnings, categories: [] });
  const format = value(args, 'format') ?? 'text';
  if (format === 'json') {
    io.stdout(`${JSON.stringify(report.scenarios.filter((s) => !flow || s.flow === flow), null, 2)}\n`);
    return EXIT.ok;
  }
  if (format !== 'text') throw new UsageError('scenarios supports --format text or json');
  const color = !args.flags.has('no-color') && (args.flags.has('color') || (io.isTTY && !io.env['NO_COLOR']));
  io.stdout(scenariosToText(report, { color, all: args.flags.has('all'), ...(flow ? { flow } : {}) }));
  return EXIT.ok;
}

async function cmdSketch(args: ParsedArgs, io: CliIO, lang: Lang): Promise<number> {
  const sentence = args.positional.join(' ').trim();
  if (!sentence) throw new UsageError(lang === 'es' ? 'Escribe los pasos: missing-layer sketch "Compra -> Pago -> Envío"' : 'Write the steps: missing-layer sketch "Order -> Payment -> Shipping"');
  const result = sketch(sentence, lang);
  const write = value(args, 'write');
  const text = `# ${lang === 'es' ? 'Modelo generado por' : 'Model generated by'} missing-layer sketch "${sentence.replace(/[\r\n"]/g, ' ')}"\n${toYaml(result.model)}`;
  // Read back the YAML that is written, so line numbers in the report match the file.
  const { model, warnings } = loadModel(text, write ?? 'sketch.yaml');
  if (write) writeOut(write, text, io, args.flags.has('force'));
  const report = analyze(model, { lang, warnings });
  const format = formatOf(args);
  if (format === 'text') {
    const head = lang === 'es' ? 'Cómo entendí cada paso:' : 'How each step was read:';
    io.stdout(`${head}\n${result.notes.map((n) => `  • ${n}`).join('\n')}\n${write ? (lang === 'es' ? `Modelo guardado en ${write}\n` : `Model written to ${write}\n`) : ''}\n`);
  }
  const output = render(report, model, format, args, io, []);
  const out = value(args, 'out');
  if (out) io.stdout(summaryLine(report, lang, writeOut(out, output, io, true), io));
  else io.stdout(output);
  return EXIT.ok;
}

async function cmdCompare(args: ParsedArgs, io: CliIO, lang: Lang): Promise<number> {
  const [a, b] = args.positional;
  if (!a || !b) throw new UsageError('Usage: missing-layer compare <before.yaml> <after.yaml>');
  const before = readModelFile(a, io);
  const after = readModelFile(b, io);
  const plugins = await pluginsOf(args, io);
  const cmp = compareReports(analyze(before.model, { lang, plugins, warnings: before.warnings }), analyze(after.model, { lang, plugins, warnings: after.warnings }));
  const format = value(args, 'format') ?? 'text';
  const color = !args.flags.has('no-color') && (args.flags.has('color') || (io.isTTY && !io.env['NO_COLOR']));
  if (format === 'json') io.stdout(`${JSON.stringify(cmp, null, 2)}\n`);
  else if (format === 'md' || format === 'markdown') io.stdout(comparisonToMarkdown(cmp, lang));
  else if (format === 'text') io.stdout(comparisonToText(cmp, lang, color));
  else throw new UsageError('compare supports --format text, md or json');
  const threshold = failOn(args);
  if (threshold && cmp.opened.some((g) => SEVERITIES.indexOf(g.severity) <= SEVERITIES.indexOf(threshold))) return EXIT.gaps;
  return EXIT.ok;
}

function cmdValidate(args: ParsedArgs, io: CliIO, lang: Lang): number {
  const file = args.positional[0];
  if (!file) throw new UsageError('Missing model file: missing-layer validate <model.yaml>');
  const { model, warnings } = readModelFile(file, io);
  const steps = model.flows.reduce((n, f) => n + f.steps.length, 0);
  io.stdout(
    lang === 'es'
      ? `✓ ${file}: ${model.components.length} componentes, ${model.flows.length} flujos (${steps} pasos), ${model.entities.length} entidades, ${model.rules.length} reglas, ${model.checks.length} verificaciones.\n`
      : `✓ ${file}: ${model.components.length} components, ${model.flows.length} flows (${steps} steps), ${model.entities.length} entities, ${model.rules.length} rules, ${model.checks.length} checks.\n`,
  );
  for (const w of warnings) io.stdout(`  ! ${w}\n`);
  return EXIT.ok;
}

function cmdInit(args: ParsedArgs, io: CliIO, lang: Lang): number {
  const file = args.positional[0] ?? (lang === 'es' ? 'sistema.yaml' : 'system.yaml');
  const full = resolve(io.cwd, file);
  writeNew(full, file, lang === 'es' ? STARTER_ES : STARTER_EN, args.flags.has('force'));
  io.stdout(lang === 'es' ? `Modelo inicial escrito en ${file}. Edítalo y ejecuta: missing-layer analyze ${file} --lang es\n` : `Starter model written to ${file}. Edit it, then run: missing-layer analyze ${file}\n`);
  return EXIT.ok;
}

async function cmdExplain(args: ParsedArgs, io: CliIO, lang: Lang): Promise<number> {
  const plugins = await pluginsOf(args, io);
  const detectors = [...BUILT_IN_DETECTORS, ...plugins.flatMap((p) => p.detectors ?? [])];
  const id = args.positional[0];
  if (id) {
    const d = detectors.find((x) => x.id === id);
    if (!d) throw new UsageError(`Unknown detector "${id}". Run "missing-layer explain" for the list`);
    io.stdout(`${d.id}\n${categoryLabel(lang, d.category)}\n\n${d.summary[lang]}\n\nhttps://github.com/AleReyes77/missing-layer/blob/main/docs/DETECTORS.md#${d.id}\n`);
    return EXIT.ok;
  }
  const out: string[] = [];
  for (const c of CATEGORIES) {
    const list = detectors.filter((d) => d.category === c);
    if (list.length === 0) continue;
    out.push(categoryLabel(lang, c));
    for (const d of list) out.push(`  ${d.id.padEnd(28)} ${d.summary[lang]}`);
    out.push('');
  }
  io.stdout(out.join('\n'));
  return EXIT.ok;
}

export async function run(argv: string[], io: CliIO): Promise<number> {
  let lang: Lang = parseLang(io.env['MISSING_LAYER_LANG'] ?? io.env['LANG']);
  try {
    const args = parseArgs(argv);
    const langFlag = value(args, 'lang');
    if (langFlag) {
      if (!['en', 'es'].includes(langFlag)) throw new UsageError('--lang must be en or es');
      lang = langFlag as Lang;
    }
    if (args.flags.has('version')) {
      io.stdout(`${VERSION}\n`);
      return EXIT.ok;
    }
    if (args.flags.has('help') || !args.command || args.command === 'help') {
      io.stdout(help(lang));
      return args.command || args.flags.has('help') ? EXIT.ok : EXIT.usage;
    }
    switch (args.command) {
      case 'analyze':
        return await cmdAnalyze(args, io, lang);
      case 'scenarios':
        return await cmdScenarios(args, io, lang);
      case 'sketch':
        return await cmdSketch(args, io, lang);
      case 'compare':
        return await cmdCompare(args, io, lang);
      case 'validate':
        return cmdValidate(args, io, lang);
      case 'init':
        return cmdInit(args, io, lang);
      case 'explain':
        return await cmdExplain(args, io, lang);
      default:
        throw new UsageError(`Unknown command "${args.command}". Run "missing-layer --help"`);
    }
  } catch (error) {
    if (error instanceof ModelError) {
      io.stderr(`${lang === 'es' ? 'El modelo tiene errores' : 'The model has errors'}:\n${error.issues.map((i) => `  ${i.line ? `line ${i.line}: ` : ''}${i.message}${i.path ? ` (${i.path})` : ''}`).join('\n')}\n`);
      return EXIT.usage;
    }
    if (error instanceof UsageError) {
      io.stderr(`${error.message}\n`);
      return EXIT.usage;
    }
    io.stderr(`${(error as Error)?.message ?? String(error)}\n`);
    return EXIT.usage;
  }
}
