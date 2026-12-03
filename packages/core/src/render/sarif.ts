// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** SARIF 2.1.0 output, so GitHub code scanning (and other tools) show gaps on the model file. */
import { BUILT_IN_DETECTORS } from '../detectors/index.js';
import type { Detector, Report, Severity } from '../types.js';
import { HOMEPAGE, TOOL_NAME, VERSION } from '../version.js';

const LEVEL: Record<Severity, 'error' | 'warning' | 'note'> = { critical: 'error', high: 'error', medium: 'warning', low: 'note' };
const RANK: Record<Severity, number> = { critical: 90, high: 70, medium: 40, low: 10 };

export function toSarif(report: Report, extraDetectors: Detector[] = []): Record<string, unknown> {
  const detectors = [...BUILT_IN_DETECTORS, ...extraDetectors];
  const used = [...new Set(report.gaps.map((g) => g.detector))];
  const rules = used.map((id) => {
    const d = detectors.find((x) => x.id === id);
    const text = d ? d.summary[report.lang] : id;
    return {
      id,
      name: id.replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase()),
      shortDescription: { text },
      fullDescription: { text },
      helpUri: `${HOMEPAGE}/blob/main/docs/DETECTORS.md#${id}`,
      properties: { category: d?.category ?? 'custom', tags: ['design-gap', d?.category ?? 'custom'] },
    };
  });
  const uri = (report.model.source ?? 'model.yaml').replace(/\\/g, '/');
  const results = report.gaps.map((gap) => {
    const loc = gap.locations[0];
    const result: Record<string, unknown> = {
      ruleId: gap.detector,
      ruleIndex: used.indexOf(gap.detector),
      level: LEVEL[gap.severity],
      message: { text: `${gap.title}\n\n${gap.explanation}\n\n${gap.suggestion}` },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri },
            region: { startLine: loc?.line ?? 1 },
          },
          logicalLocations: [{ name: gap.subject, fullyQualifiedName: loc?.path ?? '' }],
        },
      ],
      partialFingerprints: { missingLayerGap: gap.id },
      properties: { severity: gap.severity, rank: RANK[gap.severity], category: gap.category, inferred: gap.inferred },
    };
    if (gap.accepted) result['suppressions'] = [{ kind: 'external', justification: gap.accepted.reason }];
    return result;
  });
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: { driver: { name: TOOL_NAME, version: VERSION, semanticVersion: VERSION, informationUri: HOMEPAGE, rules } },
        results,
      },
    ],
  };
}
