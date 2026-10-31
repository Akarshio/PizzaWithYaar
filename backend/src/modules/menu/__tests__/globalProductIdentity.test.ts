import test from "node:test";
import assert from "node:assert/strict";
import { buildInitialGlobalProductKey, normalizeGlobalProductKey } from "../globalProductIdentity.js";

test("initial global product keys are deterministic across outlets for exact normalized name/category", () => {
  assert.equal(buildInitialGlobalProductKey(" Paneer Pizza ", "Pizza"), "paneer-pizza__pizza");
  assert.equal(buildInitialGlobalProductKey("PANEER   PIZZA", "PIZZA"), "paneer-pizza__pizza");
});

test("initial key generation does not fuzzy-match different product names", () => {
  assert.notEqual(buildInitialGlobalProductKey("Paneer Pizza", "Pizza"), buildInitialGlobalProductKey("Paneer Cheese Pizza", "Pizza"));
});

test("explicit keys are normalized and validated using the existing key format", () => {
  assert.equal(normalizeGlobalProductKey("  Paneer_Pizza "), "paneer_pizza");
  assert.throws(() => normalizeGlobalProductKey("Paneer Pizza!"), /must use 1-80/i);
});

test("initial key generation refuses an ambiguous/too-long slug rather than truncating it", () => {
  assert.throws(() => buildInitialGlobalProductKey("p".repeat(75), "pizza"), /exceeds 80 characters/i);
});
