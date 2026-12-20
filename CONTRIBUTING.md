# Contributing

Use a supported Node LTS and npm. Install with npm ci --ignore-scripts. Use installed Chrome locally, or install Playwright Chromium and set CI=true for browser tests. Run npm run format and npm run verify. Run npm run bench for performance-sensitive changes. Run npm run demo and inspect desktop and narrow layouts.

Use small changes, public documentation links, independent code and invented fixtures. Never paste real labels, customer records, vendor datasets or credentials. For carrier additions see [adapter guidance](docs/integrations.md). Include ambiguity, malformed input and replay tests. All contributions must follow [zero-cost requirements](docs/zero-cost.md) and be redistributable under MIT.

For releases, review breaking changes and apply semantic versioning. During 0.x, incompatible changes require a minor bump and migration notes. Update changelog, verify clean checkout on all supported LTS versions, inspect npm pack, audit dependencies and licences, scan history and review screenshots. Confirm naming and rights. The prepublishOnly guard intentionally blocks publication pending separate maintainer release approval. No auto-release.
