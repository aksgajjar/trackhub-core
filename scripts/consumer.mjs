import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
const dir = mkdtempSync(join(tmpdir(), "trackhub-consumer-"));
const run = (exe, args) => execFileSync(exe, args, { cwd: dir, encoding: "utf8" });
try {
  const [pack] = JSON.parse(
    execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", dir], {
      encoding: "utf8",
    }),
  );
  const allowed = ["package.json", "LICENSE", "README.md", "dist/cjs/package.json"];
  for (const format of ["cjs", "esm"])
    for (const file of ["index", "events", "tracking", "adapters", "types", "change", "shipment"])
      for (const suffix of ["js", "d.ts"]) allowed.push(`dist/${format}/${file}.${suffix}`);
  assert.deepEqual(pack.files.map((f) => f.path).sort(), allowed.sort());
  writeFileSync(join(dir, "package.json"), '{"private":true}');
  run("npm", [
    "install",
    "--offline",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
    `./${pack.filename}`,
  ]);
  cpSync("examples", join(dir, "examples"), { recursive: true });
  const readme = readFileSync("README.md", "utf8");
  assert.ok(readme.includes(readFileSync("examples/quick.mjs", "utf8").trim()));
  assert.equal(run(process.execPath, ["examples/quick.mjs"]).trim(), "PARTIALLY_DELIVERED 50 1");
  run(process.execPath, ["examples/recipes.mjs"]);
  for (const format of ["mts", "cts"]) {
    const file = `consumer.${format}`;
    writeFileSync(
      join(dir, file),
      'import {summarizeShipment,type Shipment} from "trackhub-core";const input:Shipment={shipmentId:"example",expected:1,events:[]};if(summarizeShipment(input).missing!==1)throw Error("bad summary")',
    );
    run("tsc", ["--strict", "--module", "nodenext", "--target", "es2022", file]);
    run(process.execPath, [`consumer.${format === "mts" ? "mjs" : "cjs"}`]);
  }
  const esm = allowed
    .filter((x) => x.startsWith("dist/esm/") && x.endsWith(".js"))
    .map((x) => readFileSync(join(dir, "node_modules/trackhub-core", x)));
  console.log(
    "Installed",
    pack.filename,
    pack.size,
    "B,",
    allowed.length,
    "files. ESM combined gzip",
    gzipSync(Buffer.concat(esm)).length,
    "B. Recipes, TS, ESM, CJS passed.",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
