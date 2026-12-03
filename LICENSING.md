# Licensing

The Missing Layer follows an **open core** model.

| Part | Where | License |
| --- | --- | --- |
| Engine, scenario generator, 32 detectors, YAML reader, renderers, CLI, examples (this repository) | Public | [AGPL-3.0-or-later](LICENSE) |
| Premium plugins (model discovery from code, OpenAPI, infrastructure and traces; drift between the model and production traffic; assisted modelling from documents; team history and hosted service) | Private repository | Commercial, all rights reserved |
| Name and logo "The Missing Layer" | — | Not licensed, see [TRADEMARKS.md](TRADEMARKS.md) |

## What the AGPL means for you

- **Evaluate, learn, use internally, run it in your CI:** allowed, free of charge.
- **Modify it:** allowed. If you distribute your modified version, or **let people use it over a network**
  (for example as a hosted design-review service), you must publish the full source code of your version under
  the AGPL.
- **Sell it as a closed product or a competing SaaS without publishing your changes:** not allowed under the AGPL.
  You need a commercial license.

## Commercial license

A commercial license removes the AGPL obligations (closed-source embedding, private SaaS, OEM) and gives access to
the premium plugins. To ask for one, open a
[licensing request](https://github.com/AleReyes77/missing-layer/issues/new?template=licensing.yml).
Do not put personal or company data in the public issue; the conversation continues privately.

Dual licensing is possible because every contributor signs the [Contributor License Agreement](CLA.md).

## Third-party code

The Missing Layer has **zero runtime dependencies** (it even reads YAML with its own parser). Development tools
(TypeScript, Node.js type definitions) are used only to build and are not distributed with the program.
