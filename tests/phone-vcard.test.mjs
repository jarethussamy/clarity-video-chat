import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePhone, sameNumber, digitsOf } from "../src/phone/phone.mjs";
import { parseVCard, classifyRecord } from "../src/contacts/vcard.mjs";

test("US number normalizes to E.164 string with display format", () => {
  const r = normalizePhone("434 555 0123", "US");
  assert.equal(r.ok, true);
  assert.equal(r.e164, "+14345550123");
  assert.equal(typeof r.e164, "string");
  assert.equal(r.display, "+1 434 555 0123");
});

test("international number parses without a default country", () => {
  const r = normalizePhone("+44 20 7946 0958");
  assert.equal(r.ok, true);
  assert.equal(r.e164, "+442079460958");
  assert.equal(r.country, "GB");
});

test("extension is separated, never folded into E.164", () => {
  const r = normalizePhone("434-555-0123 ext 89", "US");
  assert.equal(r.ok, true);
  assert.equal(r.e164, "+14345550123");
  assert.equal(r.ext, "89");
});

test("short US number is rejected with a digit-count explanation", () => {
  const r = normalizePhone("555 0123", "US");
  assert.equal(r.ok, false);
  assert.match(r.reason, /10 digits/);
});

test("garbage is rejected with an actionable message", () => {
  const r = normalizePhone("call me maybe", "US");
  assert.equal(r.ok, false);
  assert.ok(r.reason.length > 10);
});

test("sameNumber compares E.164 only; digitsOf strips formatting", () => {
  assert.equal(sameNumber("+14345550123", "+14345550123"), true);
  assert.equal(sameNumber("+14345550123", "+442079460958"), false);
  assert.equal(digitsOf("+1 (434) 555-0123"), "14345550123");
});

const VCF = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "FN:Jane",
  "  Doe", // folded continuation
  "TEL;TYPE=CELL:+1 434-555-0123",
  "TEL;TYPE=WORK:+1 434-555-0199",
  "PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRg==",
  "NOTE:private note that must be ignored",
  "EMAIL:jane@example.com",
  "END:VCARD",
  "BEGIN:VCARD",
  "VERSION:4.0",
  "FN;ENCODING=QUOTED-PRINTABLE:J=C3=A9an Luc",
  "TEL:+44 20 7946 0958",
  "END:VCARD",
  "BEGIN:VCARD",
  "VERSION:3.0",
  "FN:No Number Person",
  "END:VCARD",
].join("\r\n");

test("vCard: folded lines, multiple TELs, QP name; photo/note/email ignored", () => {
  const { records, errors } = parseVCard(VCF);
  assert.equal(errors.length, 0);
  assert.equal(records.length, 3);
  assert.equal(records[0].name, "Jane Doe");
  assert.equal(records[0].numbers.length, 2);
  assert.equal(records[0].numbers[0].label, "mobile");
  assert.equal(records[0].numbers[1].label, "work");
  assert.ok(!JSON.stringify(records).includes("private note"));
  assert.ok(!JSON.stringify(records).includes("jane@example.com"));
  assert.ok(!JSON.stringify(records).includes("/9j/"));
  assert.equal(records[1].name, "Jéan Luc");
  assert.equal(records[2].numbers.length, 0);
});

test("classification: new / already-added / needs-review / no-number", () => {
  const existing = [
    { id: "c1", name: "Jane Doe", phone: "+14345550123" },
    { id: "c2", name: "Other Name", phone: "+442079460958" },
  ];
  const norm = (raw) => normalizePhone(raw, "US");
  const { records } = parseVCard(VCF);
  // Jane Doe: exact number + same name -> already added
  assert.equal(classifyRecord(records[0], existing, norm).status, "already-added");
  // Jéan Luc: number belongs to "Other Name" -> needs review (never name-merge)
  assert.equal(classifyRecord(records[1], existing, norm).status, "needs-review");
  // No number person
  assert.equal(classifyRecord(records[2], existing, norm).status, "no-number");
  // A genuinely new record
  const fresh = { name: "New Person", numbers: [{ raw: "+1 212 555 0147", label: "mobile" }] };
  assert.equal(classifyRecord(fresh, existing, norm).status, "new");
  // Same name, different number -> needs review, never auto-merge
  const renamed = { name: "Jane Doe", numbers: [{ raw: "+1 212 555 0147", label: "mobile" }] };
  assert.equal(classifyRecord(renamed, existing, norm).status, "needs-review");
});
