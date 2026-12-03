<p align="center"><img src="docs/assets/logo.svg" width="72" height="72" alt="Logo de The Missing Layer"></p>

# The Missing Layer

[![CI](https://github.com/AleReyes77/missing-layer/actions/workflows/ci.yml/badge.svg)](https://github.com/AleReyes77/missing-layer/actions/workflows/ci.yml)
[![CodeQL](https://github.com/AleReyes77/missing-layer/actions/workflows/codeql.yml/badge.svg)](https://github.com/AleReyes77/missing-layer/actions/workflows/codeql.yml)
[![Secret scan](https://github.com/AleReyes77/missing-layer/actions/workflows/secret-scan.yml/badge.svg)](https://github.com/AleReyes77/missing-layer/actions/workflows/secret-scan.yml)
[![Licencia: AGPL v3](https://img.shields.io/badge/licencia-AGPL--3.0--or--later-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A522.18-0b8a62)
![Dependencias en ejecución](https://img.shields.io/badge/dependencias%20en%20ejecuci%C3%B3n-0-6250d6)

🇬🇧 [Read in English](README.md)

**El software que descubre lo que falta para que un sistema funcione.**

Los sistemas saben qué tienen, qué está conectado, qué funciona y qué está fallando. Pero casi nunca saben **qué
debería existir y todavía no existe**. Una tienda tiene página web, pasarela de pagos, inventario y transportista, y
cada pieza funciona. Pero cuando el pago sale bien y la reserva de inventario falla, nada le devuelve el dinero al
cliente — y no aparece ningún error, porque nadie diseñó esa comprobación.

Los linters, las pruebas y el monitoreo buscan defectos en lo que se construyó. The Missing Layer busca defectos en
**lo que nunca se construyó**. Tú describes cómo funciona el sistema; el motor genera todos los escenarios de falla
que esa descripción permite y señala las piezas que faltan:

```text
$ missing-layer sketch "Compra -> Pago -> Inventario -> Envío -> Confirmación" --lang es

Cómo entendí cada paso:
  • Compra: registra el pedido en la tienda
  • Pago: cobra dinero con un proveedor de pagos externo (puede fallar o no responder)
  • Inventario: reserva stock en el servicio de inventario
  • Envío: registra el envío con un transportista externo
  • Confirmación: notifica al cliente (no se puede deshacer)

[CRÍTICO] No hay respuesta definida cuando «Inventario» falla después de que «Pago» salió bien
  respuesta · Compra → Pago → Inventario → Envío → Confirmación › Inventario · sketch.yaml:47
  Por qué importa: Escenario: Compra ✓ → Pago ✓ → Inventario ✗ failure. En ese momento «Dinero cobrado»
  ya ocurrió y nada lo deshace. No es un error en lo que se construyó: es una situación que nadie diseñó.
  En producción se ve como silencio: sin error, sin alerta, con un registro inconsistente.
  Qué construir: Define cómo deshacer «Dinero cobrado» (`effect.undo`) y agrega `on.failure: compensate`,
  o pasa el caso a una persona con `{ do: escalate, notify: <equipo> }`.
```

## Qué encuentra

Siete tipos de ausencia, 32 detectores ([lista completa](docs/DETECTORS.md)):

| Tipo | Ejemplo |
| --- | --- |
| **Situaciones sin respuesta definida** | El pago salió bien y la reserva de inventario falló: no hay procedimiento. Un "sin respuesta" tratado como falla aunque el cobro pudo pasar. |
| **Fallas y dependencias sin recuperación** | Un flujo se detiene con el dinero cobrado y nada deshecho. Un cobro que se reintenta sin ser idempotente. Una llamada a un proveedor sin tiempo límite ni plan B. Un reembolso que puede fallar sin que nadie se entere. |
| **Verificaciones que faltan** | Dinero cobrado en un sistema, envío registrado en otro, y nada compara ambos. Un invariante que todos suponen y nadie revisa. Un monitoreo que no le avisa a nadie. |
| **Estados sin transiciones** | Un pedido que queda en `pendiente` para siempre después de una falla. Un estado al que nada llega o del que nada sale. Una espera de un webhook sin tiempo límite. |
| **Reglas sin validación** | "El descuento nunca supera el 30 %" escrito, pero sin validarse en ningún lado (o solo en el navegador). |
| **Conexiones que deberían existir** | Un evento que se publica y nadie consume; un consumidor que espera un evento que nadie publica; una dependencia que nadie declaró. |
| **Procesos sin responsable** | Un flujo crítico sin dueño; un "escalar a una persona" que no nombra a nadie. |

## Cómo funciona

1. **Modelo** — un archivo YAML describe componentes, flujos (pasos, resultados posibles y qué hace el sistema
   con cada uno), efectos y cómo deshacerlos, entidades y sus estados, reglas, invariantes y verificaciones.
   Las claves van en inglés; los nombres y textos, en el idioma que quieras. ([formato](docs/MODEL-FORMAT.md))
2. **Escenarios** — cada flujo se recorre con todos los resultados de cada paso (éxito, falla, sin respuesta,
   rechazo…), siguiendo las respuestas que define el modelo. Cada camino termina con respuesta, sin respuesta,
   inconsistente (efectos que quedan colgando), atascado (un estado del que nada lo saca) o sin fin.
3. **Expectativas** — el motor también deduce lo que nadie declaró, por ejemplo: "estos dos sistemas deben
   coincidir, así que algo debería conciliarlos".
4. **Informe** — cada vacío trae el escenario concreto, por qué importa, qué construir y el YAML que lo cierra.
   Los vacíos que aceptas a propósito quedan registrados con su motivo. ([arquitectura](docs/ARCHITECTURE.md))

<p align="center"><img src="docs/assets/report.png" width="860" alt="Informe HTML: el flujo de compra dibujado como plano, con las respuestas que faltan como formas punteadas"></p>

El informe HTML dibuja cada flujo como un plano: lo que existe en línea sólida y **lo que falta como formas
punteadas, "fantasmas"**.

## Inicio rápido

Requiere Node.js 22.18 o superior. Sin dependencias en ejecución.

```bash
git clone https://github.com/AleReyes77/missing-layer.git
cd missing-layer
npm ci && npm run build

# Empieza con una frase…
node packages/cli/dist/main.js sketch "Compra -> Pago -> Inventario -> Envío -> Confirmación" --lang es --write mi-sistema.yaml

# …afina el modelo y analízalo
node packages/cli/dist/main.js analyze mi-sistema.yaml --lang es
node packages/cli/dist/main.js analyze mi-sistema.yaml --lang es --format html --out informe.html
```

(Con `npm link -w packages/cli` el comando queda simplemente como `missing-layer`.)

## Comandos

| Comando | Qué hace |
| --- | --- |
| `analyze <modelo>` | Informe de vacíos (`--format text\|md\|json\|html\|sarif`, `--out`, `--lang en\|es`, `--only <tipos>`, `--fail-on <gravedad>`, `--verbose` para ver los arreglos en YAML). |
| `scenarios <modelo>` | Lista cada escenario generado y su veredicto (`--flow`, `--all`, `--format json`). |
| `sketch "<A -> B -> C>"` | Arma un primer modelo desde una frase, en español o inglés, y lo analiza (`--write` para guardarlo). |
| `compare <antes> <después>` | Vacíos cerrados, nuevos y pendientes entre dos versiones del diseño. |
| `validate <modelo>` | Solo revisa el modelo, con números de línea y sugerencias "¿quisiste decir…?". |
| `init [archivo]` | Escribe un modelo inicial comentado (`--lang es` en español). |
| `explain [detector]` | Qué busca cada detector. |

Códigos de salida: `0` bien · `1` vacíos iguales o peores que `--fail-on` · `2` error de uso o del modelo.

## En integración continua

Guarda el modelo junto al código, revísalo en los pull requests y deja que el pipeline detecte vacíos nuevos:

```bash
missing-layer analyze arquitectura/sistema.yaml --fail-on critical
missing-layer analyze arquitectura/sistema.yaml --format sarif --out missing-layer.sarif   # GitHub code scanning
missing-layer compare main.yaml rama.yaml --format md --lang es                            # comentario en el PR
```

El flujo completo está en [examples/ci/missing-layer.yml](examples/ci/missing-layer.yml).

## Ejemplos

| Archivo | Qué muestra |
| --- | --- |
| [`examples/shop.yaml`](examples/shop.yaml) | Compra → Pago → Inventario → Envío → Confirmación, con los vacíos que nadie diseñó. |
| [`examples/shop-fixed.yaml`](examples/shop-fixed.yaml) | La misma tienda con todos los vacíos cerrados: 100/100. Prueba `npm run demo:compare`. |
| [`examples/suscripciones.yaml`](examples/suscripciones.yaml) | Un modelo de suscripciones SaaS escrito en español (`npm run demo:es`). |
| [`examples/plugins/personal-data.mjs`](examples/plugins/personal-data.mjs) | Un plugin: datos personales que nunca se pueden borrar. |

## Proyecto

- [Formato del modelo](docs/MODEL-FORMAT.md) · [Detectores](docs/DETECTORS.md) · [Arquitectura](docs/ARCHITECTURE.md) ·
  [Open core y plugins](docs/OPEN-CORE.md) · [Guía de protección](docs/legal/PROTECCION.es.md)
- [Cómo contribuir](CONTRIBUTING.md) (CLA y commits firmados) · [Seguridad](SECURITY.md) ·
  [Código de conducta](CODE_OF_CONDUCT.md) · [Cambios](CHANGELOG.md)

## Licencia

The Missing Layer es **open core**: este repositorio se publica bajo la
[GNU Affero General Public License v3.0 o posterior](LICENSE). Los plugins premium (descubrir el modelo desde el
código y las trazas, diferencias con producción, modelado asistido, historial de equipo, servicio alojado) son
comerciales. Hay licencia comercial para los usos que la AGPL no permite — ver [LICENSING.md](LICENSING.md).

"The Missing Layer" y su logotipo son marcas de Alejandro Reyes y no están cubiertos por la licencia del código —
ver [TRADEMARKS.md](TRADEMARKS.md).

Copyright © 2026 Alejandro Reyes.
