// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/**
 * @missing-layer/core — public API.
 *
 *   const { model, warnings } = loadModel(readFileSync('shop.yaml', 'utf8'), 'shop.yaml');
 *   const report = analyze(model, { lang: 'es', warnings });
 *   console.log(toText(report));
 */
export { analyze, analyzeText, computeCoverage, computeScore, gapsAtOrAbove } from './analyze.js';
export { compareReports, type Comparison } from './compare.js';
export {
  BUILT_IN_DETECTORS,
  CONNECTION_DETECTORS,
  enforcingSteps,
  handoffCovered,
  handoffsOf,
  OWNERSHIP_DETECTORS,
  RECOVERY_DETECTORS,
  RESPONSE_DETECTORS,
  RULE_DETECTORS,
  ruleEnforced,
  STATE_DETECTORS,
  VERIFICATION_DETECTORS,
  type Handoff,
} from './detectors/index.js';
export { formatIssue, ModelError, type ModelIssue } from './errors.js';
export { acceptedCount, CATEGORY_LABEL, categoryLabel, gapCount, parseLang, SEVERITY_LABEL, severityCount, severityCountLabel, severityLabel, ui, VERDICT_LABEL, verdictCount, verdictLabel } from './i18n.js';
export { DEFAULT_OUTCOMES, flowStart, loadModel, MODEL_LIMITS, normalizeModel, type LoadResult } from './model.js';
export { esc, md, wrap } from './render/common.js';
export { toHtml } from './render/html.js';
export { comparisonToMarkdown, toMarkdown } from './render/markdown.js';
export { toSarif } from './render/sarif.js';
export { comparisonToText, scenariosToText, toText, type TextOptions } from './render/text.js';
export { describePath, hasExit, isUncertainOutcome, SCENARIO_LIMITS, simulate, simulateFlow, type FlowSimulation, type ModelSimulation } from './scenarios.js';
export { sketch, splitSketch, type SketchResult } from './sketch.js';
export * from './types.js';
export { clean, closest, slug } from './util.js';
export { HOMEPAGE, TOOL_NAME, VERSION } from './version.js';
export { parseYaml, toYaml, YAML_LIMITS, type ParsedDocument } from './yaml.js';
