# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/) and
the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Open-core boundary guard (`npm run scan:open-core`, also part of `npm run check` and CI): fails if private or
  premium code (`premium/`, `plugins-private/`, or a `tier: 'premium'` plugin copied into the open core) is tracked
  in this public repository. Turns the `.gitignore` convention into an enforced invariant.

### Fixed

- Spanish reports agree in number after a count ("3 críticos", "5 atascados", "1 aceptado", "1 vacío").
- `npm run demo:es` now analyzes the example it ships (`examples/suscripciones.yaml`).

## [0.1.1] - 2026-12-02

### Security

- The CLI reads model files through a single file descriptor and creates files atomically (`wx`), so a file
  cannot be swapped between the check and the use (CodeQL js/file-system-race).
- `slug()` and the sketch sentence splitter run in linear time on adversarial input and bound their input
  (CodeQL js/polynomial-redos).

## [0.1.0] - 2026-12-02

### Added

- `@missing-layer/core`: system model (components, flows with steps and outcomes, side effects with undo,
  entities with states, dependencies, events, rules, invariants, checks, accepted gaps) with defaults, synonyms,
  reference checks and "did you mean" hints.
- Zero-dependency YAML reader (strict subset, line numbers for every key, bounded, no anchors) and writer; JSON
  input.
- Scenario generator: every flow through every outcome of every step, following the handlers the model defines;
  verdicts handled, unhandled, inconsistent, stuck and unbounded; state transitions derived from the flows.
- 32 detectors in seven kinds of absence — situations without a response, failures and dependencies without
  recovery, missing verifications, states without transitions, rules without validation, connections that should
  exist, processes without an owner — including inferred hand-offs between systems that nobody reconciles.
- Design completeness score, coverage per dimension, accepted gaps (with wildcards), plugins with
  `transformReport`.
- Reports in text, Markdown, JSON, SARIF 2.1.0 (GitHub code scanning) and self-contained HTML with a blueprint of
  each flow where missing answers are drawn as dashed "ghost" shapes, in English and Spanish.
- `missing-layer analyze | scenarios | sketch | compare | validate | init | explain`; `--fail-on` for CI.
- `sketch`: builds a first model from one sentence such as `Compra -> Pago -> Inventario -> Envío -> Confirmación`.
- Examples: an online shop with planted gaps, the same shop with every gap closed, a SaaS subscription model in
  Spanish, a personal-data plugin and a CI workflow.
- AGPL-3.0 open core, CLA, trademark policy, security policy, CodeQL, TruffleHog, Dependabot, signed commits.
