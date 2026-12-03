# Detectors

Every gap has a stable id `<detector>:<key>` (use it in `accepted:`). Run `missing-layer explain <detector>` for the short version in English or Spanish.

Cada vacío tiene un id estable `<detector>:<clave>` (úsalo en `accepted:`). Ejecuta `missing-layer explain <detector> --lang es` para la versión corta en español.

| Kind | Detectors |
| --- | --- |
| Situations without a defined response · Situaciones sin respuesta definida | [`unhandled-outcome`](#unhandled-outcome), [`retry-without-exit`](#retry-without-exit), [`endless-loop`](#endless-loop), [`ambiguous-timeout`](#ambiguous-timeout) |
| Failures and dependencies without recovery · Fallas y dependencias sin recuperación | [`missing-compensation`](#missing-compensation), [`retry-without-idempotency`](#retry-without-idempotency), [`dependency-without-timeout`](#dependency-without-timeout), [`dependency-without-fallback`](#dependency-without-fallback), [`unguarded-compensation`](#unguarded-compensation), [`irreversible-before-risk`](#irreversible-before-risk) |
| Missing verifications · Verificaciones que faltan | [`unverified-handoff`](#unverified-handoff), [`unverified-invariant`](#unverified-invariant), [`silent-check`](#silent-check), [`unmonitored-critical-flow`](#unmonitored-critical-flow) |
| States without transitions · Estados sin transiciones | [`stuck-after-failure`](#stuck-after-failure), [`dead-end-state`](#dead-end-state), [`unbounded-wait`](#unbounded-wait), [`no-way-out`](#no-way-out), [`unreachable-state`](#unreachable-state), [`missing-terminal`](#missing-terminal) |
| Rules without validation · Reglas sin validación | [`unenforced-rule`](#unenforced-rule), [`client-only-rule`](#client-only-rule) |
| Connections that should exist · Conexiones que deberían existir | [`event-without-producer`](#event-without-producer), [`event-without-consumer`](#event-without-consumer), [`undeclared-dependency`](#undeclared-dependency), [`event-without-dead-letter`](#event-without-dead-letter), [`undescribed-component`](#undescribed-component), [`isolated-component`](#isolated-component) |
| Processes without an owner · Procesos sin responsable | [`escalation-without-owner`](#escalation-without-owner), [`flow-without-owner`](#flow-without-owner), [`component-without-owner`](#component-without-owner), [`unknown-owner`](#unknown-owner) |

## Situations without a defined response

*Situaciones sin respuesta definida*

### unhandled-outcome

A step can end in an outcome (failure, timeout, rejection) for which the model defines no response.

> Un paso puede terminar en un resultado (falla, sin respuesta, rechazo) para el que el modelo no define ninguna respuesta.

### retry-without-exit

A step retries, but nothing says what happens when the retries run out (or they never run out).

> Un paso reintenta, pero nada dice qué pasa cuando se agotan los reintentos (o nunca se agotan).

### endless-loop

A `goto` sends the flow back to an earlier step with no limit, so it can loop forever.

> Un `goto` devuelve el flujo a un paso anterior sin límite, así que puede quedar en un ciclo infinito.

### ambiguous-timeout

A timeout is handled as a failure although the side effect may have happened (the charge may have gone through).

> Un "sin respuesta" se trata como falla aunque el efecto pudo ocurrir (el cobro pudo pasar).

## Failures and dependencies without recovery

*Fallas y dependencias sin recuperación*

### missing-compensation

A flow stops after a failure while earlier side effects (money charged, stock reserved) stay done and nothing undoes them.

> Un flujo se detiene tras una falla mientras efectos anteriores (dinero cobrado, stock reservado) quedan hechos y nada los deshace.

### retry-without-idempotency

A step with a side effect is retried but is not idempotent, so a retry can repeat the effect (charge twice, ship twice).

> Un paso con efecto se reintenta sin ser idempotente, así que un reintento puede repetir el efecto (cobrar dos veces, enviar dos veces).

### dependency-without-timeout

A synchronous call to another component has no timeout, so one slow dependency can hang the caller.

> Una llamada síncrona a otro componente no tiene tiempo límite, así que una dependencia lenta puede colgar a quien la llama.

### dependency-without-fallback

A synchronous dependency on an external or critical component has no retry, fallback or circuit breaker.

> Una dependencia síncrona de un componente externo o crítico no tiene reintento, plan B ni cortacircuitos.

### unguarded-compensation

An undo that moves money (a refund) can itself fail, and nothing says who finds out.

> Una acción que deshace un movimiento de dinero (un reembolso) también puede fallar, y nada dice quién se entera.

### irreversible-before-risk

Something that cannot be undone (an e-mail, a shipment) happens before steps that can still fail.

> Algo que no se puede deshacer (un correo, un envío) ocurre antes de pasos que todavía pueden fallar.

## Missing verifications

*Verificaciones que faltan*

### unverified-handoff

Two systems must agree (paid ⇒ shipment registered), but nothing compares them: a lost hand-off stays invisible.

> Dos sistemas deben coincidir (pagado ⇒ envío registrado), pero nada los compara: un traspaso perdido queda invisible.

### unverified-invariant

An invariant is written down, but no check ever verifies it.

> Un invariante está escrito, pero ninguna verificación lo comprueba.

### silent-check

A monitor or reconciliation finds problems, but tells nobody (no alert target, no owner).

> Un monitoreo o conciliación encuentra problemas, pero no le avisa a nadie (sin destinatario ni responsable).

### unmonitored-critical-flow

A critical flow (money, critical components) has no monitor, alert or reconciliation watching it.

> Un flujo crítico (dinero, componentes críticos) no tiene monitoreo, alerta ni conciliación que lo vigile.

## States without transitions

*Estados sin transiciones*

### stuck-after-failure

A failure path ends the flow but leaves the entity in an in-between state that nothing moves out of.

> Un camino de falla termina el flujo pero deja la entidad en un estado intermedio del que nada la saca.

### dead-end-state

A non-final state with no way out: whatever enters it stays there forever.

> Un estado no final sin salida: lo que entra ahí se queda para siempre.

### unbounded-wait

A state that only something outside the system (a person, a carrier, a webhook) can end, with no timeout.

> Un estado que solo algo externo al sistema (una persona, un transportista, un webhook) puede terminar, sin tiempo límite.

### no-way-out

A group of states that can move between each other but can never reach a final state.

> Un grupo de estados que se mueven entre sí pero nunca pueden llegar a un estado final.

### unreachable-state

A declared state that no transition and no flow can ever reach.

> Un estado declarado al que ninguna transición ni flujo puede llegar nunca.

### missing-terminal

An entity with states but no final state: there is no definition of "done".

> Una entidad con estados pero sin estado final: no existe una definición de "terminado".

## Rules without validation

*Reglas sin validación*

### unenforced-rule

A business rule is stated, but no step validates it and no check verifies it.

> Una regla de negocio está escrita, pero ningún paso la valida y ninguna verificación la comprueba.

### client-only-rule

A business rule is only validated in the user interface, so a direct API call bypasses it.

> Una regla de negocio solo se valida en la interfaz, así que una llamada directa a la API se la salta.

## Connections that should exist

*Conexiones que deberían existir*

### event-without-producer

Something waits for an event that nothing ever publishes.

> Algo espera un evento que nada publica nunca.

### event-without-consumer

An event is published, but nothing listens to it.

> Un evento se publica, pero nada lo escucha.

### undeclared-dependency

A flow makes one component call another, but the dependency is not part of the architecture description.

> Un flujo hace que un componente llame a otro, pero esa dependencia no está en la descripción de la arquitectura.

### event-without-dead-letter

When a consumer fails to process an event, the message has nowhere to go and is lost.

> Cuando un consumidor no logra procesar un evento, el mensaje no tiene a dónde ir y se pierde.

### undescribed-component

A component is used by flows or dependencies but never described (kind, owner, criticality).

> Un componente se usa en flujos o dependencias pero nunca se describe (tipo, responsable, criticidad).

### isolated-component

A component is described but nothing uses it: no flow, dependency, event or check.

> Un componente está descrito pero nada lo usa: ningún flujo, dependencia, evento ni verificación.

## Processes without an owner

*Procesos sin responsable*

### escalation-without-owner

A failure is "escalated to a person", but nobody is named to receive it.

> Una falla se "escala a una persona", pero no se nombra a nadie para recibirla.

### flow-without-owner

A flow has no owner: when it breaks, nobody is responsible for fixing it.

> Un flujo no tiene responsable: cuando falla, nadie está a cargo de arreglarlo.

### component-without-owner

A described component has no owner (critical and external ones matter most).

> Un componente descrito no tiene responsable (importan más los críticos y los externos).

### unknown-owner

An owner is named that is not one of the declared teams (a typo, a reorganized or a dissolved team).

> Se nombra un responsable que no está entre los equipos declarados (un error de tipeo, un equipo reorganizado o disuelto).
