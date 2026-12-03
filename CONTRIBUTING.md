# Contributing to The Missing Layer

Thanks for helping find what systems are missing. Issues and pull requests are welcome in English or Spanish.

## Before you start

1. **Sign the CLA.** On your first pull request a bot asks you to sign the [Contributor License Agreement](CLA.md)
   by posting a comment. Pull requests cannot be merged without it. The CLA keeps the open core and the commercial
   license compatible; you keep the copyright of your work.
2. **Sign your commits.** `main` only accepts signed commits. The simplest way is SSH signing:

   ```bash
   git config gpg.format ssh
   git config user.signingkey ~/.ssh/id_ed25519.pub
   git config commit.gpgsign true
   ```

   Then add the same public key to GitHub as a **Signing key** (Settings → SSH and GPG keys).
3. **Never commit secrets or private models.** A model of your company's system describes its architecture; keep
   it out of public repositories (`missing-layer-report.*`, `*.sarif` and `reports/` are git-ignored).
   `npm run scan:secrets` must pass.

## Development

```bash
npm ci
npm run build          # TypeScript project references → packages/*/dist
npm test               # node:test, no extra tools
npm run check          # build + type-check + tests + secret scan (run this before every push)
npm run demo           # analyze examples/shop.yaml
npm run demo:sketch    # build a model from one sentence
```

## Guidelines

- The engine (`packages/core`) must stay **dependency-free** and must not use Node-only APIs: it also runs in
  browsers.
- **Every gap explains itself**: what is missing, the concrete scenario when there is one, why it matters, what to
  build and, when possible, the YAML fragment that closes it. A detector that cannot explain a gap should not
  report it.
- Prefer **fewer, truer gaps**. When two detectors would report the same root cause, one of them must step aside
  (see how `missing-compensation` leaves irreversible effects to `irreversible-before-risk`).
- Gap keys are part of the public contract (teams use them in `accepted:`). Do not change them casually.
- New detectors need a test with a minimal model that proves the gap is found — and one that proves the fixed
  model is quiet.
- User-facing text exists in English and Spanish.

## Plugins

Rules specific to a domain often belong in a plugin instead of the core. See [docs/OPEN-CORE.md](docs/OPEN-CORE.md)
and [examples/plugins/personal-data.mjs](examples/plugins/personal-data.mjs).
