# Architecture

```
model.yaml ──► yaml.ts ──► model.ts ──► scenarios.ts ──► detectors/* ──► analyze.ts ──► render/*
              (parse,      (normalize,   (walk every      (32 rules in    (ids, acceptance,  (text, md, json,
               lines)       defaults,     outcome, follow   7 categories)   sorting, coverage,  sarif, html)
                            references)   handlers)                         score, plugins)
```

Two packages, zero runtime dependencies:

| Package | Contents |
| --- | --- |
| `packages/core` (`@missing-layer/core`) | Everything above. Pure functions, no Node-only APIs, so it also runs in a browser. |
| `packages/cli` (`@missing-layer/cli`) | The `missing-layer` command: file I/O, arguments, plugin loading, exit codes. `run(argv, io)` takes its I/O as parameters so it is tested without a terminal. |

## 1. Reading the model (`yaml.ts`, `model.ts`)

`parseYaml` reads a strict YAML subset and records the line of every key and list item (`flows[0].steps[2]` → 42).
`normalizeModel` turns the raw data into a typed `SystemModel`:

- defaults (step kind from the component kind, outcomes from the step kind, ids from labels);
- synonyms (`db` → `database`, `rollback` → `compensate`, `retry 3`, `-> step`);
- references (unknown states, `goto` targets and kinds are **errors**; unknown rules, checks or effects are
  **warnings** with a "did you mean");
- inference: components only referenced are created as *undescribed*; each flow's entry component depends on the
  components its steps use; events collect producers and consumers from steps and flows; money is detected in
  effect names.

All structural problems are collected and thrown together as one `ModelError`, each with its line.

## 2. Generating scenarios (`scenarios.ts`)

For each flow, a depth-first walk tries **every outcome of every step**. The happy outcome continues; any other
outcome follows its handler (`continue`, `ignore`, `goto`, `retry → then`, `compensate`, `abort`, `end`,
`escalate`). Along the way the walk tracks:

- completed side effects (to know what is left dangling when the flow stops);
- uncertain effects (a timeout may or may not have completed the effect);
- the entity state (every `set`), which also yields the **derived transitions**.

Each path ends with a verdict: `handled`, `unhandled` (an outcome with no answer), `inconsistent` (stopped with
effects that nobody undoes), `stuck` (the entity stays in a state nothing else moves it out of) or `unbounded`
(a retry without limit or a loop). Walks are bounded (`SCENARIO_LIMITS`).

## 3. Detecting absences (`detectors/`)

A detector receives the model, the scenarios and the derived transitions and returns gap drafts. Detectors are
grouped by the kind of absence they find:

| File | Kind | Examples |
| --- | --- | --- |
| `response.ts` | Situations without a defined response | `unhandled-outcome`, `retry-without-exit`, `ambiguous-timeout` |
| `recovery.ts` | Failures and dependencies without recovery | `missing-compensation`, `retry-without-idempotency`, `dependency-without-timeout` |
| `verification.ts` | Missing verifications | `unverified-handoff` (inferred), `unverified-invariant`, `silent-check` |
| `state.ts` | States without transitions | `stuck-after-failure`, `dead-end-state`, `unbounded-wait`, `no-way-out` |
| `rules.ts` | Rules without validation | `unenforced-rule`, `client-only-rule` |
| `connection.ts` | Connections that should exist | `event-without-consumer`, `event-without-producer`, `undeclared-dependency` |
| `ownership.ts` | Processes without an owner | `flow-without-owner`, `escalation-without-owner` |

The full list with explanations is in [DETECTORS.md](DETECTORS.md). Detectors avoid reporting one root cause
twice (for example `missing-compensation` leaves irreversible effects to `irreversible-before-risk`).

### Inferred expectations

Some gaps are about things nobody declared. The clearest is `unverified-handoff`: inside a flow, when an effect in
one system is followed by an effect in another system (money charged → shipment registered), the engine expects
something to verify that both sides agree — an invariant, or a reconciliation check. If nothing does, the hand-off
can be lost silently. These gaps are marked `inferred`.

## 4. Assembling the report (`analyze.ts`)

- Gap ids are `<detector>:<key>` and stable across runs, so teams can `accept` them.
- Detectors and plugins that throw or return malformed drafts are skipped with a warning; an analysis never fails
  because of a plugin.
- Gaps are sorted: open before accepted, then by severity, kind and position in the file.
- **Coverage** measures each dimension (scenarios handled, outcomes with a response, hand-offs verified, invariants
  verified, rules enforced, dependencies with recovery, healthy states, owned flows and components).
- **Design completeness** = average coverage − a bounded penalty per open gap, capped at 49 while a critical gap is
  open and at 79 while a high one is.

## 5. Rendering (`render/`)

Text (terminal, optional colors), Markdown (pull request comments), JSON (the `Report` object), SARIF 2.1.0
(GitHub code scanning; accepted gaps become suppressions) and HTML. The HTML report is a single file without
scripts or external resources, protected by a Content-Security-Policy; each flow is drawn as a blueprint where the
missing answers appear as dashed "ghost" shapes.
