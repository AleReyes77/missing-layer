<p align="center"><img src="docs/assets/logo.svg" width="72" height="72" alt="The Missing Layer logo"></p>

# The Missing Layer

[![CI](https://github.com/AleReyes77/missing-layer/actions/workflows/ci.yml/badge.svg)](https://github.com/AleReyes77/missing-layer/actions/workflows/ci.yml)
[![CodeQL](https://github.com/AleReyes77/missing-layer/actions/workflows/codeql.yml/badge.svg)](https://github.com/AleReyes77/missing-layer/actions/workflows/codeql.yml)
[![Secret scan](https://github.com/AleReyes77/missing-layer/actions/workflows/secret-scan.yml/badge.svg)](https://github.com/AleReyes77/missing-layer/actions/workflows/secret-scan.yml)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A522.18-0b8a62)
![Runtime dependencies](https://img.shields.io/badge/runtime%20dependencies-0-6250d6)

🇪🇸 [Leer en español](README.es.md)

**Finds what your system should have — and was never built.**

Systems know what they have, what is connected, what works and what is failing. They rarely know **what should
exist and does not**. A shop has a website, a payment provider, an inventory and a carrier, and each piece works.
But when the payment succeeds and the stock reservation fails, nothing refunds the customer — and no error is
raised, because nobody designed that check.

Linters, tests and monitoring look for defects in what was built. The Missing Layer looks for defects in **what was
never built**. You describe how the system works; it builds every failure scenario the description allows and
reports the missing pieces:

```text
$ missing-layer analyze examples/shop.yaml

Design completeness  20/100  █████░░░░░░░░░░░░░░░░░░░
31 gaps: 3 critical · 12 high · 12 medium · 4 low   (1 accepted)
Scenarios: 13 generated · 6 handled · 1 no answer · 1 inconsistent · 5 stuck

[CRITICAL] No defined response when “Reserve stock” fails after “Charge card” succeeded
  response · Purchase › Reserve stock · examples/shop.yaml:87
  Why it matters: Scenario: Create order ✓ → Charge card ✓ → Reserve stock ✗ failure. At that moment
  “Money charged” already happened, and nothing undoes it. This is not a bug in what was built — it is a
  situation nobody designed for. In production it shows up as silence: no error, no alert, an inconsistent record.
  What to build: Add `on.failure: compensate` to “Reserve stock”. The compensation would run: Refund payment.

[HIGH] Nothing verifies that “Money charged” is always followed by “Stock reserved”
  verification · Purchase › Reserve stock · examples/shop.yaml:72
  …
```

## What it finds

Seven kinds of absence, 32 detectors ([full list](docs/DETECTORS.md)):

| Kind | Example |
| --- | --- |
| **Situations without a defined response** | Payment succeeded, stock reservation failed — no procedure. A timeout handled as a failure although the charge may have gone through. |
| **Failures and dependencies without recovery** | A flow stops with money charged and nothing undone. A retried charge that is not idempotent. A call to a provider with no timeout or plan B. A refund that can fail with nobody told. |
| **Missing verifications** | Money charged in one system, shipment registered in another, and nothing ever compares both. An invariant everybody assumes and nothing checks. A monitor that alerts nobody. |
| **States without transitions** | An order left in `pending` forever after a failure. A state nothing ever reaches, or nothing ever leaves. A wait for a webhook with no timeout. |
| **Rules without validation** | "Discounts never exceed 30%" written down, enforced nowhere — or only in the browser. |
| **Connections that should exist** | An event published that nobody consumes; a consumer waiting for an event nobody publishes; a dependency nobody declared. |
| **Processes without an owner** | A critical flow with no owner; an escalation "to a person" that names nobody. |

## How it works

1. **Model** — a YAML file describes components, flows (steps, outcomes and what the system does on each one),
   side effects and how to undo them, entities and their states, rules, invariants and checks.
   ([format](docs/MODEL-FORMAT.md))
2. **Scenarios** — every flow is walked through every outcome of every step (success, failure, timeout,
   rejection…), following the handlers the model defines. Each path ends handled, unanswered, inconsistent
   (effects left dangling), stuck (a state nothing moves out of) or unbounded.
3. **Expectations** — the engine also infers what nobody declared, such as "these two systems must agree, so
   something should reconcile them".
4. **Report** — every gap comes with the concrete scenario, why it matters, what to build and the YAML that
   closes it. Gaps you accept on purpose are recorded with a reason. ([architecture](docs/ARCHITECTURE.md))

<p align="center"><img src="docs/assets/report.png" width="860" alt="HTML report: the purchase flow drawn as a blueprint, with missing answers as dashed ghost shapes"></p>

The HTML report draws each flow as a blueprint: what exists in solid lines, **what is missing as dashed "ghost"
shapes**.

## Quick start

Requires Node.js 22.18 or newer. No runtime dependencies.

```bash
git clone https://github.com/AleReyes77/missing-layer.git
cd missing-layer
npm ci && npm run build

# Start from one sentence…
node packages/cli/dist/main.js sketch "Order -> Payment -> Inventory -> Shipping -> Confirmation" --write my-system.yaml

# …refine the model, then analyze it
node packages/cli/dist/main.js analyze my-system.yaml
node packages/cli/dist/main.js analyze my-system.yaml --format html --out report.html
```

(After `npm link -w packages/cli` the command is simply `missing-layer`.)

A model in a few lines:

```yaml
components:
  - { id: shop, owner: commerce }
  - { id: payments, kind: external, critical: true, owner: payments }
  - { id: inventory, owner: logistics }
flows:
  - id: purchase
    owner: commerce
    entry: shop
    steps:
      - id: charge
        component: payments
        effect: { id: money.charged, undo: Refund payment }
        on: { failure: abort, timeout: { do: retry, max: 3, then: abort } }
      - id: reserve
        component: inventory
        effect: { id: stock.reserved, undo: Release stock }
        # on.failure: ?   ← The Missing Layer points here
```

## Commands

| Command | What it does |
| --- | --- |
| `analyze <model>` | Report the gaps (`--format text\|md\|json\|html\|sarif`, `--out`, `--lang en\|es`, `--only <kinds>`, `--fail-on <severity>`, `--verbose` for the YAML fixes). |
| `scenarios <model>` | List every generated scenario and its verdict (`--flow`, `--all`, `--format json`). |
| `sketch "<A -> B -> C>"` | Build a first model from one sentence, in English or Spanish, and analyze it (`--write` to save it). |
| `compare <before> <after>` | Gaps closed, opened and remaining between two versions of a design. |
| `validate <model>` | Check the model only, with line numbers and "did you mean" hints. |
| `init [file]` | Write a commented starter model (`--lang es` for Spanish). |
| `explain [detector]` | What each detector looks for. |

Exit codes: `0` ok · `1` gaps at or above `--fail-on` · `2` usage or model error.

## In CI

Keep the model next to the code, review it in pull requests and let the pipeline catch new gaps:

```bash
missing-layer analyze architecture/system.yaml --fail-on critical
missing-layer analyze architecture/system.yaml --format sarif --out missing-layer.sarif   # GitHub code scanning
missing-layer compare main.yaml branch.yaml --format md                                   # PR comment
```

A complete workflow is in [examples/ci/missing-layer.yml](examples/ci/missing-layer.yml).

## Examples

| File | What it shows |
| --- | --- |
| [`examples/shop.yaml`](examples/shop.yaml) | Purchase → Payment → Inventory → Shipping → Confirmation, with the gaps nobody designed. |
| [`examples/shop-fixed.yaml`](examples/shop-fixed.yaml) | The same shop with every gap closed: 100/100. Try `npm run demo:compare`. |
| [`examples/suscripciones.yaml`](examples/suscripciones.yaml) | A SaaS subscription model written in Spanish (`npm run demo:es`). |
| [`examples/plugins/personal-data.mjs`](examples/plugins/personal-data.mjs) | A plugin: personal data that can never be erased. |

## Library

```js
import { readFileSync } from 'node:fs';
import { analyze, loadModel, toText } from '@missing-layer/core';

const { model, warnings } = loadModel(readFileSync('system.yaml', 'utf8'), 'system.yaml');
const report = analyze(model, { lang: 'en', warnings });
console.log(report.score, report.gaps.map((g) => g.id));
console.log(toText(report));
```

The core has no Node-only APIs and runs in the browser as well.

## Project

- [Model format](docs/MODEL-FORMAT.md) · [Detectors](docs/DETECTORS.md) · [Architecture](docs/ARCHITECTURE.md) ·
  [Open core and plugins](docs/OPEN-CORE.md)
- [Contributing](CONTRIBUTING.md) (CLA and signed commits) · [Security](SECURITY.md) ·
  [Code of conduct](CODE_OF_CONDUCT.md) · [Changelog](CHANGELOG.md)

## License

The Missing Layer is **open core**: this repository is licensed under the
[GNU Affero General Public License v3.0 or later](LICENSE). Premium plugins (model discovery from code and
traces, production drift, assisted modelling, team history, hosted service) are commercial. A commercial license
is available for uses the AGPL does not allow — see [LICENSING.md](LICENSING.md).

"The Missing Layer" and its logo are trademarks of Alejandro Reyes and are not covered by the code license — see
[TRADEMARKS.md](TRADEMARKS.md).

Copyright © 2026 Alejandro Reyes.
