import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
rmSync("dist", { recursive: true, force: true });
execFileSync("tsc", [], { stdio: "inherit" });
execFileSync(
  "tsc",
  [
    "--module",
    "commonjs",
    "--moduleResolution",
    "node",
    "--ignoreDeprecations",
    "6.0",
    "--outDir",
    "dist/cjs",
  ],
  { stdio: "inherit" },
);
writeFileSync("dist/cjs/package.json", '{"type":"commonjs"}\n');
