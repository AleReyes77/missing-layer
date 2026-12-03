// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

export interface ModelIssue {
  message: string;
  /** Path inside the model, e.g. `flows[0].steps[1].component`. */
  path?: string;
  /** 1-based line in the model file. */
  line?: number;
}

export function formatIssue(issue: ModelIssue): string {
  const where = issue.line ? `line ${issue.line}: ` : '';
  const path = issue.path ? ` (${issue.path})` : '';
  return `${where}${issue.message}${path}`;
}

/** The model file cannot be read or does not describe a system. Carries every problem found, with lines. */
export class ModelError extends Error {
  readonly issues: ModelIssue[];

  constructor(issues: ModelIssue[]) {
    super(issues.map(formatIssue).join('\n'));
    this.name = 'ModelError';
    this.issues = issues;
  }
}
