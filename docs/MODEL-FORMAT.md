# Model format

A model is a YAML (or JSON) file that describes **what a system does**. The Missing Layer reads it, generates every
failure scenario the model allows and reports **what the system should also have**. Keys are in English; names,
labels and statements can be in any language.

Every collection can be written as a list (`- id: orders`) or as a map (`orders: { ... }`, the key becomes the id).
Unknown fields produce a warning with a "did you mean" hint; fields starting with `x-` are ignored silently.

```yaml
system: { name: Shop, description: … }
teams: [commerce, payments]
components: [...]
entities: [...]
flows: [...]
dependencies: [...]
events: [...]
rules: [...]
invariants: [...]
checks: [...]
accepted: [...]
```

## `components`

| Field | Meaning |
| --- | --- |
| `id` | Required. Letters, digits, `.`, `-`, `_`, `/`, `:`. |
| `name` | Display name. |
| `kind` | `service` (default), `database`, `queue`, `external`, `ui`, `job`, `store`, `human`. Synonyms such as `api`, `db`, `third-party`, `frontend`, `worker`, `cache`, `team` are accepted. |
| `owner` | Team that answers for it. |
| `critical` | `true` when an outage is an incident. Raises severities and requires monitoring and recovery. |
| `tags` | Free labels, for plugins (for example `pii`). |

Components referenced by flows or dependencies but not described are created automatically and reported as
`undescribed-component`.

## `entities`

Things with a life cycle (an order, a subscription, a ticket).

| Field | Meaning |
| --- | --- |
| `states` | List of states. If omitted, taken from `transitions`. |
| `initial` | Start state (default: the first one). |
| `terminal` | Final states. Without them nobody can tell a finished record from a forgotten one. |
| `transitions` | `- from -> to` or `{ from, to, on, timeout: true, external: true }`. `timeout` marks timers (expiry, cleanup); `external` marks things the system does not control (a person, a carrier, a webhook). |

Flows also move entities: every `set:` in a step or handler becomes a derived transition. You only declare the
transitions no flow performs.

## `flows`

| Field | Meaning |
| --- | --- |
| `id`, `name` | Identity. |
| `owner` | Team that answers for the flow end to end. |
| `entity` | Entity whose state the flow changes. |
| `start` | State the entity is in when the flow starts (default: its initial state). |
| `entry` | Component that orchestrates the flow (default: the first step's component). It "calls" every other component used, which creates the dependencies the engine checks. |
| `critical` | Marks the flow as critical. Flows that move money or touch critical components are critical anyway. |
| `consumes` | Events that start the flow. |
| `steps` | Ordered list of steps. A step can be written as a plain string (`- Validate address`). |

### Steps

| Field | Meaning |
| --- | --- |
| `id`, `action` | Identity and label (`id` defaults to a slug of `action`). |
| `component` | Where it runs. |
| `kind` | `compute`, `call`, `external`, `write`, `publish`, `wait`, `human`. Default from the component kind (`external` → `external`, `database` → `write`, `queue` → `publish`, `human` → `human`, otherwise `call`; no component → `compute`). |
| `outcomes` | Possible results; **the first one is the happy path**. Default by kind: `compute` [success] · `call`/`write`/`publish` [success, failure] · `external` [success, failure, timeout] · `wait` [success, timeout] · `human` [success, rejected, timeout]. |
| `on` | What the system does for each non-happy outcome (see handlers). `otherwise` (or `*`) applies to outcomes without their own entry. A handler for an outcome not in the list adds it. |
| `effect` | The side effect the step leaves when it succeeds: `money.charged` or `{ id, label, undo, undoFails, irreversible, expires, money }`. |
| `undo` | Shortcut for `effect.undo`. |
| `idempotent` | `true` when doing it twice is the same as doing it once (an idempotency key). Required before retrying a step with an effect. |
| `timeout`, `retry` | Step-level limits (`retry: 3` or `{ max: 3 }`). They count as the recovery mechanism of the inferred dependency. |
| `set` | Entity state after success. |
| `publishes`, `consumes` | Event ids. |
| `validates` | Rule ids this step enforces. |

#### Effects

| Field | Meaning |
| --- | --- |
| `undo` | The action that reverses it ("Refund payment", "Release stock"). Without it, a later failure leaves the effect dangling. |
| `undoFails` | What happens when the undo itself fails (`escalate`, a team, a queue). Required for money. |
| `irreversible` | It cannot be taken back (an e-mail, a parcel handed over). Put such steps after the risky ones. |
| `expires` | It goes away by itself (a reservation with a time-to-live); no undo needed. |
| `money` | It moves money. Detected automatically from words such as *payment, charge, refund, invoice, pago, cobro, reembolso, factura*; set it explicitly to override. |

#### Handlers

| Handler | What happens in the scenario |
| --- | --- |
| `continue` | Go on to the next step. |
| `ignore` | Go on as if nothing happened (the step's `set` does not apply — add `set:` to the handler if the state should still move). |
| `retry` | Try again. The happy path is already explored; what matters is what happens **when the retries run out**: give `max` and `then`. |
| `compensate` | Undo every completed effect, in reverse order, using each effect's `undo`. The flow ends failed. |
| `abort` | Stop. Completed effects stay as they are. |
| `end` | Stop on purpose (usually with `set:` a failure state). Completed effects stay as they are. |
| `escalate` | Hand the case to a person: `{ do: escalate, notify: <team> }`. |
| `goto <step>` | Jump to another step (also `-> step`). Loops are bounded by the simulator and reported. |

Object form: `{ do: retry, max: 3, then: { do: compensate, set: cancelled } }`, `{ do: end, set: payment_failed }`,
`{ do: escalate, notify: support }`. If `do` is omitted: `to` means `goto`, `notify` means `escalate`, `set` means `end`.

## `dependencies`

`{ from, to, mode: sync|async, timeout, retry, fallback, circuitBreaker }`. Dependencies used by flows are inferred
(entry component → step component); declare them to document timeouts and recovery. Once you declare one, the
undeclared ones are reported as `undeclared-dependency`.

## `events`

`{ id, producers, consumers, deadLetter }`. Producers and consumers also come from `publishes`/`consumes` in steps
and flows.

## `rules`

Business rules: `{ id, statement, enforcedBy: [check or step ids], owner }`. A rule is enforced when a step
`validates` it, a check `verifies` it, or `enforcedBy` names a check or a step.

## `invariants`

Facts that must hold across systems: `{ id, statement, when: <effect id>, then: <effect id>, within, checkedBy }`.
Declaring `when`/`then` covers the hand-off between both effects; `checkedBy` (or a check that `verifies` the
invariant) makes it verified.

## `checks`

`{ id, name, kind, verifies, owner, alertsTo, schedule }` with `kind`: `validation`, `reconciliation`, `monitor`,
`alert`, `test`. `verifies` lists rule, invariant, flow, step, effect or event ids. A reconciliation that verifies a
flow covers every hand-off inside it.

## `accepted`

Gaps you reviewed and accept on purpose:

```yaml
accepted:
  - gap: isolated-component:legacy-crm
    reason: Being decommissioned in Q1
    by: commerce
  - gap: "undeclared-dependency:*"      # trailing * matches a prefix
    reason: We document dependencies elsewhere
```

Accepted gaps stay in the report (marked), do not count towards the score or `--fail-on`, and a stale acceptance
(one that matches nothing) produces a warning.

## YAML subset

Supported: block mappings and sequences, `- key: value` items, plain/single/double-quoted scalars, numbers,
`true`/`false`, `null`/`~`, flow collections (also across lines), `|` and `>` block scalars, comments.
Not supported on purpose: anchors, aliases, tags, several documents, and `yes`/`no` as booleans.
