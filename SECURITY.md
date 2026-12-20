# Security

Report vulnerabilities privately via GitHub private vulnerability reporting when enabled. Otherwise request a private channel from the repository owner without disclosing details publicly. Never attach real shipment data. Provide a minimal synthetic reproduction, affected version and impact. Security fixes target the latest development line.

The core expects plain objects. Validate untrusted JSON, limit payload depth, size and event volume, and enforce tenant boundaries before calling it. IDs are untrusted strings. Never render them as HTML or treat change IDs as signatures. Tracking data can be personal information. Limit logs and retention.
