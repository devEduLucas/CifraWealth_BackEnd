import { test } from "node:test";
import assert from "node:assert/strict";
import { isWidgetSessionExpired } from "../src/utils/widgetSession.js";

test("widget sessions without an expiry remain valid after long inactivity", () => {
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const now = new Date("2027-01-01T00:00:00.000Z");

  assert.equal(isWidgetSessionExpired(null, now), false);
  assert.ok(now.getTime() - createdAt.getTime() > 300 * 24 * 60 * 60 * 1000);
});

test("legacy widget sessions still expire at their original deadline", () => {
  const expiresAt = new Date("2026-12-01T00:00:00.000Z");
  const now = new Date("2026-12-03T00:00:00.000Z");

  assert.equal(isWidgetSessionExpired(expiresAt, now), true);
});

test("legacy widget sessions remain valid until their original deadline", () => {
  const expiresAt = new Date("2026-12-04T00:00:00.000Z");
  const now = new Date("2026-12-03T00:00:00.000Z");

  assert.equal(isWidgetSessionExpired(expiresAt, now), false);
});
