# Integrations

Run `npm run build && npm run package:test`. This installs the packed archive into an empty consumer and runs [recipes](../examples/recipes.mjs) and the README example.

**Migrating from a number detector.** Keep the original label. Pass pasted text to extractNumbers and map each reference to detectCarrier. Replace single-carrier assumptions with candidate lists. For a shared numeric format request authoritative carrier information. Save a stable physical packageId separately. Join subsequent carrier scans by that ID. The recipes exercise ambiguous input.

**Custom adapter.** createAdapter projects each provider row to a Scan. Bind shipment and carton identity from your manifest. Map code to status, explicit-offset time to timestamp and preserve source. Supply mapping to normalizeEvent or summarizeShipment. Add a fixture for every code, unknown input, invalid time and relabel. Never map intermediate unloading to final delivery. Custom mappings are scoped to a call. Separate providers whose codes collide.

**EasyPost-style input.** easyPostDetails(context, tracker.tracking_details) returns events and mapping. Spread both into the shipment input. Supported subset of [TrackingDetail](https://docs.easypost.com/docs/trackers) includes datetime, status, message and nullable tracking_location city/country. Pre-transit maps to label creation, failure to exception and return-to-sender to return in transit. Error is unknown. The synthetic fixture in recipes runs without credentials. This is not a live integration or a complete carrier schema.

**Medusa v2 recipe.** In a local Medusa project install the tarball. Use [the POST handler](../examples/medusa.mjs) as the body of a custom route at src/api/admin/shipment-preview/route.ts. Type req as MedusaRequest&lt;Shipment&gt; and res as MedusaResponse from @medusajs/framework/http, importing Shipment from trackhub-core. Apply your existing admin authentication, input validation, size limits and order access policy. POST the synthetic scenario JSON and inspect the summary. The handler performs no order mutations. Tested with request and response doubles only. See [Medusa route conventions](https://docs.medusajs.com/learn/fundamentals/api-routes).

**Webhooks.** Verify incoming payloads in the application. Persist the history and previous summary, project supplied rows, recompute, then persist change IDs atomically with downstream work. The recipes replay a revision twice using a local Map. Real delivery retries need durable application storage outside the library.

**Browser and Workers.** [Browser module](../demo/app.mjs) imports the built ESM files using relative URLs. Run npm run demo to exercise it. [Worker module](../examples/worker.mjs) exports a standard fetch handler returning Response.json for a synthetic shipment. Tested locally in Node using Web APIs, not deployed. No Node built-ins in core.

**Scope.** UPS, FedEx, USPS, Canada Post and Royal Mail hints cover selected reference shapes only. DPD, DHL and other carriers can be represented as supplied labels. No direct carrier payload adapter or live lookup is implied.
