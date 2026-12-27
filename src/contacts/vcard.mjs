// Clarity vCard (.vcf) import parser — local only, no external fetches.
//
// Deliberately narrow (product spec section 2):
//   - Reads ONLY FN/N (name) and TEL (numbers, with TYPE hints).
//   - Ignores PHOTO, URL, NOTE, ADR, EMAIL and everything else — those
//     fields never enter the parsed output at all.
//   - Handles folded lines, quoted-printable names, Unicode, multiple TELs.
//   - Limits: file size and record count are enforced by the CALLER using
//     the exported constants; per-record errors are collected, not fatal.

export const MAX_VCF_BYTES = 2 * 1024 * 1024;
export const MAX_VCF_RECORDS = 1000;

function unfold(text) {
  // RFC 6350 folding: CRLF (or LF) followed by a space/tab continues the line.
  return String(text).replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "");
}

function decodeQP(value) {
  try {
    const bytes = [];
    const s = String(value).replace(/=\r?\n/g, "");
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
        bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
        i += 2;
      } else {
        bytes.push(s.charCodeAt(i) & 0xff);
      }
    }
    return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
  } catch {
    return String(value);
  }
}

function unescapeValue(v) {
  return String(v).replace(/\\n/gi, " ").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\").trim();
}

function telLabel(params) {
  const p = params.toUpperCase();
  if (p.includes("CELL") || p.includes("MOBILE")) return "mobile";
  if (p.includes("WORK")) return "work";
  if (p.includes("HOME")) return "home";
  return "other";
}

/**
 * Parse vCard text into candidate records:
 *   [{ name: string|null, numbers: [{ raw, label }], error?: string }]
 * Only name + numbers are returned — nothing else survives parsing.
 */
export function parseVCard(text) {
  if (typeof text !== "string") return { records: [], errors: ["not text"] };
  const lines = unfold(text).split(/\r?\n/);
  const records = [];
  const errors = [];
  let current = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^BEGIN:VCARD$/i.test(trimmed)) {
      current = { name: null, numbers: [] };
      continue;
    }
    if (/^END:VCARD$/i.test(trimmed)) {
      if (current) {
        if (records.length >= MAX_VCF_RECORDS) {
          errors.push(`record limit (${MAX_VCF_RECORDS}) reached — remaining records ignored`);
          current = null;
          break;
        }
        records.push(current);
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const [rawProp, ...paramParts] = head.split(";");
    const prop = rawProp.includes(".") ? rawProp.split(".").pop() : rawProp;
    const params = paramParts.join(";");

    try {
      if (prop.toUpperCase() === "FN") {
        current.name = /QUOTED-PRINTABLE/i.test(params)
          ? unescapeValue(decodeQP(value))
          : unescapeValue(value);
      } else if (prop.toUpperCase() === "N" && !current.name) {
        // N: Family;Given;Additional;Prefix;Suffix
        const parts = value.split(";").map(unescapeValue).filter(Boolean);
        const [family, given, additional] = value.split(";").map(unescapeValue);
        const joined = [given, additional, family].filter(Boolean).join(" ");
        current.name = joined || parts.join(" ") || null;
      } else if (prop.toUpperCase() === "TEL") {
        const raw = value.replace(/^tel:/i, "").trim();
        if (raw) current.numbers.push({ raw, label: telLabel(params) });
      }
      // Everything else (PHOTO, URL, NOTE, ADR, EMAIL, ...) is ignored
      // by design and never copied into the output.
    } catch (err) {
      errors.push(`record ${records.length + 1}: ${String(err?.message || err)}`);
    }
  }
  return { records, errors };
}

/**
 * Classify a parsed record against existing contacts (which carry E.164
 * in `phone`). Matching is by normalized number ONLY — never by name.
 * `normalize` is injected (src/phone/phone.mjs normalizePhone).
 */
export function classifyRecord(record, existingContacts, normalize) {
  const numbers = record.numbers.map((n) => {
    const r = normalize(n.raw);
    return { ...n, e164: r.ok ? r.e164 : null, display: r.ok ? r.display : null, valid: r.ok, reason: r.ok ? null : r.reason };
  });
  const valid = numbers.filter((n) => n.valid);
  if (valid.length === 0) return { status: "no-number", numbers };

  const byNumber = new Map(existingContacts.map((c) => [c.phone, c]));
  const exact = valid.find((n) => byNumber.has(n.e164));
  if (exact) {
    const owner = byNumber.get(exact.e164);
    if (!record.name || !owner.name ||
        record.name.trim().toLowerCase() === owner.name.trim().toLowerCase()) {
      return { status: "already-added", numbers, matchId: owner.id };
    }
    return { status: "needs-review", numbers, matchId: owner.id,
             reason: "Same number as an existing contact under a different name." };
  }
  const sameName = record.name && existingContacts.find(
    (c) => c.name && c.name.trim().toLowerCase() === record.name.trim().toLowerCase());
  if (sameName) {
    return { status: "needs-review", numbers, matchId: sameName.id,
             reason: "Same name as an existing contact, but a different number." };
  }
  return { status: "new", numbers };
}
