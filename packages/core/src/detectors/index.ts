// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.
import type { Detector } from '../types.js';
import { CONNECTION_DETECTORS } from './connection.js';
import { OWNERSHIP_DETECTORS } from './ownership.js';
import { RECOVERY_DETECTORS } from './recovery.js';
import { RESPONSE_DETECTORS } from './response.js';
import { RULE_DETECTORS } from './rules.js';
import { STATE_DETECTORS } from './state.js';
import { VERIFICATION_DETECTORS } from './verification.js';

/** Every detector shipped with the open core, in report order. */
export const BUILT_IN_DETECTORS: readonly Detector[] = [
  ...RESPONSE_DETECTORS,
  ...RECOVERY_DETECTORS,
  ...VERIFICATION_DETECTORS,
  ...STATE_DETECTORS,
  ...RULE_DETECTORS,
  ...CONNECTION_DETECTORS,
  ...OWNERSHIP_DETECTORS,
];

export { CONNECTION_DETECTORS, OWNERSHIP_DETECTORS, RECOVERY_DETECTORS, RESPONSE_DETECTORS, RULE_DETECTORS, STATE_DETECTORS, VERIFICATION_DETECTORS };
export { handoffCovered, handoffsOf, type Handoff } from './verification.js';
export { enforcingSteps, ruleEnforced } from './rules.js';
