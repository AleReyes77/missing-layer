// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Compares two analyses of the same system (before and after a design change). */
import type { Gap, Report } from './types.js';

export interface Comparison {
  before: { name: string; score: number; open: number };
  after: { name: string; score: number; open: number };
  /** Open before, gone (or accepted) after. */
  closed: Gap[];
  /** Not open before, open after. */
  opened: Gap[];
  /** Open in both. */
  remaining: Gap[];
}

export function compareReports(before: Report, after: Report): Comparison {
  const openBefore = new Map(before.gaps.filter((g) => !g.accepted).map((g) => [g.id, g]));
  const openAfter = new Map(after.gaps.filter((g) => !g.accepted).map((g) => [g.id, g]));
  return {
    before: { name: before.model.name, score: before.score, open: openBefore.size },
    after: { name: after.model.name, score: after.score, open: openAfter.size },
    closed: [...openBefore.values()].filter((g) => !openAfter.has(g.id)),
    opened: [...openAfter.values()].filter((g) => !openBefore.has(g.id)),
    remaining: [...openAfter.values()].filter((g) => openBefore.has(g.id)),
  };
}
