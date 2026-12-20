import { cpSync, rmSync } from "node:fs";
rmSync("site", { recursive: true, force: true });
cpSync("demo", "site", { recursive: true });
cpSync("dist/esm", "site/lib", { recursive: true, filter: (f) => !f.endsWith(".ts") });
cpSync("examples/scenarios.mjs", "site/scenarios.mjs");
