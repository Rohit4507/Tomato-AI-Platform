require("dotenv/config");
require("tsx/cjs");
const assert = require("node:assert/strict");
const { clean, scrub } = require("../src/lib/core");
for (const [input, label] of [
  ["+91 98765 43210", "PHONE"],
  ["+91-9876543210", "PHONE"],
  ["९८७६५४३२१०", "PHONE"],
  ["first.last@example.co.in", "EMAIL"],
  ["१२३४ ५६७८ ९०१२", "AADHAAR"],
  ["ABCDE1234Z", "PAN"],
  ["+1 (555) 123-4567", "PHONE"],
  ["1234-5678-9012", "AADHAAR"],
  ["৯৮৭৬৫৪৩২১০", "PHONE"],
  ["rahul.sharma@okhdfcbank", "UPI"],
  ["SBIN0123456", "IFSC"],
  ["29ABCDE1234F1Z5", "GSTIN"],
])
  assert.equal(clean(input), `[${label}]`);
assert.equal(clean("नाम: राहुल शर्मा"), "नाम: [NAME]");
assert.deepEqual(scrub({ messages: [{ content: "फोन: ९८७६५४३२१०, #1042" }] }), {
  messages: [{ content: "फोन: [PHONE], #1042" }],
});
console.log("Redaction checks passed");
