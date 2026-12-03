// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Alejandro Reyes. Part of The Missing Layer.

/**
 * Sketch: turns one sentence such as `Compra -> Pago -> Inventario -> Envío -> Confirmación` into a first system
 * model, recognising common business steps in English and Spanish (payments, stock, shipping, notifications…).
 * The sketch only contains what the sentence says — no failure handling, no owners, no checks — so analysing it
 * shows straight away what a real design still has to decide.
 */
import type { Lang } from './types.js';
import { slug, unique } from './util.js';

interface Concept {
  match: RegExp;
  component: { id: string; name: { en: string; es: string }; kind: string; critical?: boolean };
  kind: string;
  effect?: { id: string; label: { en: string; es: string }; money?: boolean; irreversible?: boolean };
  /** Entity state after the step succeeds. */
  state: string;
  /** What the engine assumed, for the user. */
  note: { en: string; es: string };
}

const CONCEPTS: Concept[] = [
  {
    match: /\b(compra|comprar|purchase|order|pedido|orden|checkout|carrito|cart|venta|sale)/i,
    component: { id: 'store', name: { en: 'Store', es: 'Tienda' }, kind: 'service' },
    kind: 'write',
    state: 'created',
    note: { en: 'records the order in the store', es: 'registra el pedido en la tienda' },
  },
  {
    match: /\b(reembols|refund|devoluci)/i,
    component: { id: 'payments', name: { en: 'Payment provider', es: 'Proveedor de pagos' }, kind: 'external', critical: true },
    kind: 'external',
    effect: { id: 'money.refunded', label: { en: 'Money refunded', es: 'Dinero reembolsado' }, money: true },
    state: 'refunded',
    note: { en: 'refunds through an external payment provider', es: 'reembolsa a través de un proveedor de pagos externo' },
  },
  {
    match: /\b(pago|pagar|cobro|cobrar|pay|payment|charge|tarjeta|card|billing)/i,
    component: { id: 'payments', name: { en: 'Payment provider', es: 'Proveedor de pagos' }, kind: 'external', critical: true },
    kind: 'external',
    effect: { id: 'money.charged', label: { en: 'Money charged', es: 'Dinero cobrado' }, money: true },
    state: 'paid',
    note: { en: 'charges money through an external payment provider (can fail or time out)', es: 'cobra dinero con un proveedor de pagos externo (puede fallar o no responder)' },
  },
  {
    match: /\b(inventario|inventory|stock|existencias|reserva|reservar|almac[eé]n|warehouse|bodega)/i,
    component: { id: 'inventory', name: { en: 'Inventory', es: 'Inventario' }, kind: 'service' },
    kind: 'call',
    effect: { id: 'stock.reserved', label: { en: 'Stock reserved', es: 'Stock reservado' } },
    state: 'reserved',
    note: { en: 'reserves stock in the inventory service', es: 'reserva stock en el servicio de inventario' },
  },
  {
    match: /\b(env[ií]o|enviar|shipping|ship|shipment|despacho|delivery|entrega|log[ií]stica|courier|paqueter)/i,
    component: { id: 'shipping', name: { en: 'Shipping carrier', es: 'Transportista' }, kind: 'external' },
    kind: 'external',
    effect: { id: 'shipment.registered', label: { en: 'Shipment registered', es: 'Envío registrado' } },
    state: 'shipped',
    note: { en: 'registers the shipment with an external carrier', es: 'registra el envío con un transportista externo' },
  },
  {
    match: /\b(factura|facturar|facturaci|invoice|receipt|recibo|comprobante)/i,
    component: { id: 'billing', name: { en: 'Billing', es: 'Facturación' }, kind: 'service' },
    kind: 'call',
    effect: { id: 'invoice.issued', label: { en: 'Invoice issued', es: 'Factura emitida' }, money: true },
    state: 'invoiced',
    note: { en: 'issues the invoice', es: 'emite la factura' },
  },
  {
    match: /\b(confirma|confirmation|notifica|notify|notification|email|e-mail|correo|mensaje|message|sms|whatsapp|aviso)/i,
    component: { id: 'notifications', name: { en: 'Notifications', es: 'Notificaciones' }, kind: 'external' },
    kind: 'external',
    effect: { id: 'customer.notified', label: { en: 'Customer notified', es: 'Cliente notificado' }, irreversible: true },
    state: 'confirmed',
    note: { en: 'notifies the customer (cannot be taken back)', es: 'notifica al cliente (no se puede deshacer)' },
  },
  {
    match: /\b(aprobaci|aprobar|approval|approve|revisi|review|autoriza|authoriz|valida)/i,
    component: { id: 'reviewers', name: { en: 'Reviewers', es: 'Revisores' }, kind: 'human' },
    kind: 'human',
    state: 'approved',
    note: { en: 'waits for a person to approve (can be rejected or never answered)', es: 'espera la aprobación de una persona (puede rechazarse o nunca responderse)' },
  },
  {
    match: /\b(registro|registrar|signup|sign-up|sign up|alta|cuenta|account|usuario|user)/i,
    component: { id: 'accounts', name: { en: 'Accounts', es: 'Cuentas' }, kind: 'service' },
    kind: 'write',
    effect: { id: 'account.created', label: { en: 'Account created', es: 'Cuenta creada' } },
    state: 'registered',
    note: { en: 'creates the account', es: 'crea la cuenta' },
  },
];

export interface SketchResult {
  /** Plain model data, ready for `normalizeModel` or `toYaml`. */
  model: Record<string, unknown>;
  /** How each step was interpreted. */
  notes: string[];
}

/** Splits `A -> B → C, D then E` into steps. */
export function splitSketch(sentence: string): string[] {
  // No `\s*` around the separators (that is quadratic on long runs of spaces): split, then trim each part.
  return sentence
    .slice(0, 2000)
    .split(/->|→|=>|⇒|>|,|;|\band then\b|\bthen\b|\by luego\b|\bluego\b|\by despu[eé]s\b|\bdespu[eé]s\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 40);
}

export function sketch(sentence: string, lang: Lang = 'en'): SketchResult {
  const t = (x: { en: string; es: string }): string => x[lang];
  const parts = splitSketch(sentence);
  if (parts.length === 0) throw new Error(lang === 'es' ? 'Escribe los pasos separados por "->", por ejemplo: "Compra -> Pago -> Envío"' : 'Write the steps separated by "->", for example: "Order -> Payment -> Shipping"');
  const components = new Map<string, Record<string, unknown>>();
  const steps: Record<string, unknown>[] = [];
  const states: string[] = ['new'];
  const notes: string[] = [];
  const usedIds = new Set<string>();
  parts.forEach((part, i) => {
    const concept = CONCEPTS.find((c) => c.match.test(part));
    let id = slug(part) || `step-${i + 1}`;
    while (usedIds.has(id)) id = `${id}-${i + 1}`;
    usedIds.add(id);
    const step: Record<string, unknown> = { id, action: part };
    if (concept) {
      const c = concept.component;
      if (!components.has(c.id)) {
        const comp: Record<string, unknown> = { id: c.id, name: t(c.name), kind: c.kind };
        if (c.critical) comp['critical'] = true;
        components.set(c.id, comp);
      }
      step['component'] = c.id;
      step['kind'] = concept.kind;
      if (concept.effect) {
        const e: Record<string, unknown> = { id: concept.effect.id, label: t(concept.effect.label) };
        if (concept.effect.money) e['money'] = true;
        if (concept.effect.irreversible) e['irreversible'] = true;
        step['effect'] = e;
      }
      let state = concept.state;
      while (states.includes(state)) state = `${state}-${i + 1}`;
      states.push(state);
      step['set'] = state;
      notes.push(`${part}: ${t(concept.note)}`);
    } else {
      const cid = slug(part) || `component-${i + 1}`;
      if (!components.has(cid)) components.set(cid, { id: cid, name: part, kind: 'service' });
      step['component'] = cid;
      step['kind'] = 'call';
      let state = `${id}-done`;
      while (states.includes(state)) state = `${state}-${i + 1}`;
      states.push(state);
      step['set'] = state;
      notes.push(lang === 'es' ? `${part}: paso genérico (llamada a un servicio que puede fallar)` : `${part}: generic step (a service call that can fail)`);
    }
    steps.push(step);
  });
  const entityName = lang === 'es' ? 'pedido' : 'order';
  const model: Record<string, unknown> = {
    system: { name: lang === 'es' ? `Boceto: ${parts.join(' → ')}` : `Sketch: ${parts.join(' → ')}`, description: sentence.trim().slice(0, 500) },
    components: [...components.values()],
    entities: [{ id: 'order', name: entityName, states: unique(states), initial: 'new', terminal: [states[states.length - 1]] }],
    flows: [{ id: 'main', name: parts.join(' → '), entity: 'order', steps }],
  };
  return { model, notes };
}
