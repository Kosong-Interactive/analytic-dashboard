import assert from "node:assert/strict";
import { test } from "node:test";

import { slimAppleRawMetadata, slimGooglePlayRawMetadata } from "./raw-metadata.js";

test("Apple raw metadata keeps only genres", () => {
  assert.deepEqual(slimAppleRawMetadata({ genres: ["Games", "Puzzle"] }), { genres: ["Games", "Puzzle"] });
  assert.deepEqual(slimAppleRawMetadata({}), {});
});

test("Google Play raw metadata keeps only genreId", () => {
  assert.deepEqual(slimGooglePlayRawMetadata({ genreId: "GAME_PUZZLE" }), { genreId: "GAME_PUZZLE" });
  assert.deepEqual(slimGooglePlayRawMetadata({ genreId: null }), {});
});
