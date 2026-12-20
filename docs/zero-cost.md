# Zero-cost contract

Core processing must remain offline and free. No runtime dependency, account, key, inference, subscription, analytics, background job, mandatory database or network. Adapters only transform supplied data. No paid tests or automatic upgrades. Use commercially compatible open-source tooling. Reject changes that require any paid tier.

After fetching development tools once, build and run locally. The demo reads only local static assets. Input stays in page memory until reload. Copy buttons write to the local clipboard on request. External documentation links open only on user action. Never enter confidential data on shared machines. No third-party scripts, fonts or tracking pixels in the demo.

Release checks:

- Inspect package manifest, tarball and dependency licences. Test offline install.
- Test without fetch, inspect browser requests and prohibit external data transmission.
- Run local CI matrix first. Keep Actions off on private repositories unless included capacity and zero overage are independently confirmed. Workflow skips private jobs. Only standard runners on public repositories after review. No external CI services, uploads or paid runners.
- No hosting required. If approved, publish only site/ on a verified free static plan and use public npm distribution. Never enable metered overage, connect billing, or auto-publish.
