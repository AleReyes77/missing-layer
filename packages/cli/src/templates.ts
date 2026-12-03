// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/** Starter models written by `missing-layer init`. They parse, and analysing them already shows a few gaps. */

export const STARTER_EN = `# The Missing Layer — system model.
# Describe what your system does; the analysis finds what it should do and nobody built.
# Reference: https://github.com/AleReyes77/missing-layer/blob/main/docs/MODEL-FORMAT.md

system:
  name: My system
  description: One sentence about what it does.

# Teams that can own flows, components and alerts.
teams: [backend, ops]

# The pieces of the system. kind: service | database | queue | external | ui | job | store | human
components:
  - id: api
    name: API
    kind: service
    owner: backend
  - id: payments
    name: Payment provider
    kind: external        # outside your control: can fail and time out
    critical: true

# Things with a life cycle. Final states go in "terminal".
entities:
  - id: order
    states: [pending, paid, failed]
    initial: pending
    terminal: [paid, failed]

# What happens, step by step. Each step has outcomes (success is the first one).
# "on" says what the system does for every other outcome:
#   continue | retry | compensate | abort | escalate | end | ignore | goto <step>
#   or { do: retry, max: 3, then: compensate }  /  { do: end, set: <state> }
flows:
  - id: checkout
    name: Checkout
    owner: backend
    entity: order
    steps:
      - id: charge
        action: Charge the card
        component: payments
        outcomes: [success, declined, timeout]
        effect: { id: money.charged, label: Money charged, undo: Refund payment }
        set: paid
        on:
          declined: { do: end, set: failed }
          # timeout: ?   <- nothing decided yet: the analysis will point at it

# Business rules and how they are enforced (a check id or a step that "validates" it).
rules:
  - id: max-amount
    statement: A single charge never exceeds 5,000 USD

# Checks: validation | reconciliation | monitor | alert | test
checks: []

# Gaps you looked at and accept on purpose (use the gap id printed by the analysis).
accepted: []
`;

export const STARTER_ES = `# The Missing Layer — modelo del sistema.
# Describe lo que hace tu sistema; el análisis encuentra lo que debería hacer y nadie construyó.
# Referencia: https://github.com/AleReyes77/missing-layer/blob/main/docs/MODEL-FORMAT.md
# (Las claves van en inglés; los textos pueden ir en español.)

system:
  name: Mi sistema
  description: Una frase sobre lo que hace.

# Equipos que pueden ser responsables de flujos, componentes y alertas.
teams: [backend, operaciones]

# Las piezas del sistema. kind: service | database | queue | external | ui | job | store | human
components:
  - id: api
    name: API
    kind: service
    owner: backend
  - id: pagos
    name: Proveedor de pagos
    kind: external        # fuera de tu control: puede fallar y no responder
    critical: true

# Cosas con ciclo de vida. Los estados finales van en "terminal".
entities:
  - id: pedido
    states: [pendiente, pagado, fallido]
    initial: pendiente
    terminal: [pagado, fallido]

# Lo que pasa, paso a paso. Cada paso tiene resultados (el primero es el exitoso).
# "on" dice qué hace el sistema con cada uno de los otros resultados:
#   continue | retry | compensate | abort | escalate | end | ignore | goto <paso>
#   o { do: retry, max: 3, then: compensate }  /  { do: end, set: <estado> }
flows:
  - id: compra
    name: Compra
    owner: backend
    entity: pedido
    steps:
      - id: cobrar
        action: Cobrar la tarjeta
        component: pagos
        outcomes: [success, declined, timeout]
        effect: { id: dinero.cobrado, label: Dinero cobrado, undo: Reembolsar pago }
        set: pagado
        on:
          declined: { do: end, set: fallido }
          # timeout: ?   <- todavía nadie lo decidió: el análisis lo va a señalar

# Reglas de negocio y cómo se hacen cumplir (una verificación o un paso que la "valida").
rules:
  - id: monto-maximo
    statement: Un cobro nunca supera 5.000 USD

# Verificaciones: validation | reconciliation | monitor | alert | test
checks: []

# Vacíos que revisaste y aceptas a propósito (usa el id que imprime el análisis).
accepted: []
`;
