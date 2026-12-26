import { test } from "node:test";
import assert from "node:assert/strict";
import { startReading, shouldRead } from "../src/reading.ts";

const current = { ID: "one", At: 10000 };
const session = startReading("alice", [current], 10500);
const incoming = { ID: "two", At: 10000 };
const english = "Can you ship 200 units by Friday?";
test("off by default and isolated per conversation", () => {
  assert.equal(shouldRead(undefined, "alice", incoming, english), false);
  assert.equal(shouldRead(session, "bob", incoming, english), false);
});
test("same-second WhatsApp arrival qualifies, but visible and paginated history do not", () => {
  assert.equal(shouldRead(session, "alice", current, english), false);
  assert.equal(
    shouldRead(session, "alice", { ID: "older", At: 9000 }, english),
    false,
  );
  assert.equal(shouldRead(session, "alice", incoming, english), true);
});
test("automatic mode skips Chinese, media markers, links, addresses, numbers and emoji", () => {
  for (const text of [
    "好的",
    "报价 USD 50",
    "[文件] photo.jpg",
    "[语音]",
    "https://example.org/a",
    "www.example.org",
    "hello@example.org",
    "1234",
    "🚀",
    "",
  ]) {
    assert.equal(shouldRead(session, "alice", incoming, text), false, text);
  }
  for (const text of ["OK", "Hi!", "See https://example.org", english]) {
    assert.equal(shouldRead(session, "alice", incoming, text), true, text);
  }
});
