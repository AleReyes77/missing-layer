# Open core and plugins

The Missing Layer splits into two layers:

| Layer | Contents | Distribution |
| --- | --- | --- |
| **Open core** (this repository) | Model format and YAML reader, scenario generator, 32 detectors, score and coverage, compare, sketch, renderers, CLI, plugin interface | Public, AGPL-3.0-or-later |
| **Premium** | Model discovery (from code, OpenAPI, Terraform/infrastructure, OpenTelemetry traces and logs), drift between the model and production traffic ("this path happens in production and is not in the design"), assisted modelling from documents and interviews, team history and alerts, hosted service | Private repository, commercial license |

Two mechanisms keep the valuable parts private without crippling the open version:

1. **Plugins.** Premium detectors and importers implement the same `MissingLayerPlugin` interface as community
   plugins. They are installed privately (a private npm package or a local folder) and loaded with `--plugin` or
   `MISSING_LAYER_PLUGINS`.
2. **Server-side processing.** A hosted deployment runs the engine and the premium plugins on its own servers;
   clients only ever receive reports, never plugin code.

## Plugin interface

```js
// my-plugin.mjs
export default {
  name: 'my-plugin',
  version: '1.0.0',
  tier: 'community', // or 'premium'
  detectors: [
    {
      id: 'my-detector',
      category: 'verification', // response | recovery | verification | state | rule | connection | ownership
      summary: { en: 'One line in English.', es: 'Una línea en español.' },
      detect(ctx) {
        // ctx.model (SystemModel), ctx.scenarios, ctx.derivedTransitions, ctx.lang, ctx.t(en, es)
        return [
          {
            key: 'unique-inside-this-detector',
            category: 'verification',
            severity: 'medium', // critical | high | medium | low
            title: ctx.t('…', '…'),
            explanation: ctx.t('…', '…'),
            suggestion: ctx.t('…', '…'),
            subject: '…',
            locations: [/* SourceRef from the model, e.g. flow.ref */],
          },
        ];
      },
    },
  ],
  transformReport(report, ctx) {
    return report; // enrich or reshape the final report
  },
};
```

A detector that throws, or returns malformed gaps, never breaks an analysis: the problem is recorded in
`report.warnings`. See [examples/plugins/personal-data.mjs](../examples/plugins/personal-data.mjs).

## Loading plugins

```bash
missing-layer analyze model.yaml --plugin ./examples/plugins/personal-data.mjs
missing-layer analyze model.yaml --plugin @my-company/missing-layer-premium
MISSING_LAYER_PLUGINS=./a.mjs,./b.mjs missing-layer analyze model.yaml
```

A plugin is code that runs with your permissions: only load plugins you trust.

## Keeping the private repository separate

- Private plugins live in their own repository; `plugins-private/` and `premium/` are git-ignored here as a safety net.
- Never copy premium code into this repository: anything pushed here is public and AGPL-licensed.
- Premium code depends on `@missing-layer/core` only through its public types and plugin interface.
