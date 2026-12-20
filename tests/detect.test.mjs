import { test } from "node:test";
import assert from "node:assert/strict";
import { detectCarrier, extractNumbers } from "trackhub-core";
const ups = `1Z${"X".repeat(16)}`;
const digits = "0".repeat(12);
for (const [input, expected] of [
  [ups, "UPS"],
  [ups.toLowerCase(), "UPS"],
  [`1Z ${"XXXX-".repeat(4)}`, "UPS"],
  ["0".repeat(16), "Canada Post"],
  ...["CA", "US", "GB"].map((s, i) => [
    `ZZ${"0".repeat(9)}${s}`,
    ["Canada Post", "USPS", "Royal Mail"][i],
  ]),
]) {
  test(`format ${expected} length ${input.length}`, () =>
    assert.equal(detectCarrier(input)[0].carrier, expected));
}
test("shared number length", () =>
  assert.deepEqual(
    detectCarrier(digits).map((x) => x.carrier),
    ["FedEx", "UPS"],
  ));
for (const s of [
  "",
  "unknown",
  "0".repeat(13),
  "0".repeat(1000000),
  "1Z fake",
  `XX${"0".repeat(9)}XX`,
])
  test(`unsupported length ${s.length}`, () => assert.deepEqual(detectCarrier(s), []));
test("bounded extraction, separators and duplicate labels", () => {
  assert.deepEqual(extractNumbers(`Box: ${ups}, ${digits}\n${ups.toLowerCase()}`), [ups, digits]);
  assert.deepEqual(extractNumbers("1Z XXXX XXXX XXXX XXXX | 0000 0000 0000"), [ups, digits]);
  assert.deepEqual(extractNumbers(`letters${"0".repeat(30000)}`), []);
  assert.throws(() => extractNumbers(" ".repeat(100001)));
});
