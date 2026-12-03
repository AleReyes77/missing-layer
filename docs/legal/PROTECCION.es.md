# Guía de protección de The Missing Layer

Este documento resume cómo el repositorio aplica cada medida de protección y qué pasos quedan en manos del autor.
No es asesoría legal: para decisiones importantes consulta con un abogado de propiedad intelectual.

## 1. Arquitectura híbrida (open core)

| Medida | Cómo está implementada |
| --- | --- |
| Núcleo abierto, funciones premium aparte | El repositorio público contiene el lector de modelos, el generador de escenarios, los 32 detectores, la CLI y los informes. Las funciones de mayor valor (descubrir el modelo desde el código, OpenAPI, la infraestructura y las trazas; detectar diferencias entre el modelo y el tráfico real de producción; modelado asistido desde documentos; historial de equipo y servicio alojado) se conectan como **plugins** mediante la interfaz `MissingLayerPlugin` ([OPEN-CORE.md](../OPEN-CORE.md)) y viven en un repositorio privado. `plugins-private/` y `premium/` están en `.gitignore`, y además `npm run scan:open-core` (dentro de `npm run check` y en CI) **falla** si ese código privado —o un plugin con `tier: 'premium'` copiado al núcleo— quedara rastreado en el repositorio público. |
| Lógica crítica en el servidor | Un despliegue alojado ejecuta el motor y los plugins premium en servidores propios; los clientes solo reciben informes, nunca el código de los plugins. |

## 2. Blindaje legal

| Medida | Cómo está implementada |
| --- | --- |
| Licencia restrictiva | **AGPL-3.0-or-later** ([LICENSE](../../LICENSE)). Si alguien modifica la herramienta y la ofrece como servicio (por ejemplo, un servicio de revisión de diseños), debe publicar su código. Se eligió AGPL (y no BSL/SSPL) porque es una licencia libre reconocida por GitHub: permite usar gratis CodeQL, Dependabot y el escaneo de secretos, y aceptar contribuciones. |
| Licencia comercial (licenciamiento dual) | [LICENSING.md](../../LICENSING.md) explica cómo pedir una licencia comercial para quien no quiera cumplir la AGPL. |
| CLA | [CLA.md](../../CLA.md) y el flujo `.github/workflows/cla.yml` (CLA Assistant Lite): cada colaborador firma con un comentario antes de que su PR pueda fusionarse. Las firmas se guardan en la rama `cla-signatures`. |
| Avisos de copyright | `NOTICE` y la cabecera `SPDX-License-Identifier: AGPL-3.0-or-later` en los archivos de código. |

## 3. Autoría y suplantación

### Commits firmados (etiqueta "Verified")

El repositorio usa firma SSH con la misma clave registrada en GitHub como **Signing key**
(`~/.ssh/id_ed25519_github_signing`). La configuración vive solo en el git local de este proyecto:

```bash
git config gpg.format ssh
git config user.signingkey ~/.ssh/id_ed25519_github_signing.pub
git config commit.gpgsign true
git config tag.gpgsign true
```

La rama `main` tiene una regla (ruleset) que exige commits firmados y bloquea el borrado y los force-push.

### Registro oficial de derechos de autor (Nicaragua)

En Nicaragua, el software se protege como obra literaria según la **Ley No. 312, Ley de Derecho de Autor y Derechos
Conexos**. La protección nace con la creación, pero el registro da una prueba oficial de autoría y de fecha.

1. Genera el paquete de evidencia del commit publicado:

   ```bash
   npm run evidence
   ```

   Esto crea en `evidence/` (fuera de git) un `.zip` con el código exacto del commit y un `MANIFEST.txt` con la
   huella **SHA-256** del zip y de cada archivo, el commit, su fecha y si está firmado.
2. Presenta la solicitud en el **Registro de la Propiedad Intelectual (RPI) del MIFIC**. Verifica con el RPI los
   requisitos y aranceles vigentes antes de ir: normalmente piden el formulario de solicitud, la identificación del
   autor, una copia de la obra (el `.zip` o una impresión del código fuente) y una descripción.
3. Guarda el `MANIFEST.txt` junto con el comprobante del registro. La huella SHA-256 demuestra que el código
   registrado es idéntico al publicado en GitHub en esa fecha.
4. Como prueba adicional de fecha, la publicación de la versión `v0.1.0` en GitHub (etiqueta firmada y release) queda
   con sello de tiempo. También puedes certificar la huella SHA-256 ante notario o con un servicio de sellado de tiempo.

### Marca

"The Missing Layer" y su logotipo están declarados como marcas del autor (™) en
[TRADEMARKS.md](../../TRADEMARKS.md) y no están cubiertos por la licencia del código. Para usar el símbolo ® hay que
registrarlas ante el mismo RPI-MIFIC (Ley No. 380, Ley de Marcas y Otros Signos Distintivos). Antes de registrar,
conviene buscar marcas parecidas ya inscritas en la misma clase (software: clase 9; servicios de software: clase 42).

## 4. Higiene de seguridad

| Medida | Cómo está implementada |
| --- | --- |
| Cero secretos | `npm run scan:secrets` (escáner propio, sin dependencias) revisa los archivos; `--history` revisa todo el historial. En CI corren el escáner propio y **TruffleHog** sobre el historial completo. GitHub secret scanning y push protection están activados. `.gitignore` bloquea `.env`, claves, certificados e informes propios (`missing-layer-report.*`, `*.sarif`, `reports/`). |
| Dependabot | `.github/dependabot.yml` (npm y GitHub Actions) más alertas y parches automáticos activados en el repositorio. |
| CodeQL | `.github/workflows/codeql.yml` con consultas `security-extended` en cada push, PR y cada semana. |
| Cadena de suministro | Cero dependencias en ejecución; las Actions están fijadas por SHA de commit; los workflows usan permisos mínimos. |
| Entradas hostiles | Los modelos analizados son datos no confiables: escape total en HTML/Markdown, CSP sin scripts, limpieza de caracteres de control, lector YAML acotado y sin anclas ni alias, claves `__proto__` rechazadas ([SECURITY.md](../../SECURITY.md)). |
| Sin red ni ejecución | El motor nunca abre conexiones de red ni ejecuta nada del modelo; solo los plugins que el usuario carga a propósito ejecutan código. |
| Reporte privado de vulnerabilidades | [SECURITY.md](../../SECURITY.md) y el reporte privado de GitHub activado. |

## 5. Lo que queda en manos del autor

- Mantener activado el 2FA de la cuenta de GitHub (idealmente con llave física o app autenticadora).
- Si alguna vez se usan tokens, que sean *fine-grained*, limitados a este repositorio y con caducidad corta.
- Registrar la obra en el RPI-MIFIC con el paquete de `npm run evidence` de cada versión importante.
- Firmar NDA y cesión de derechos con cualquier colaborador contratado antes de darle acceso al repositorio privado.
