// Clarity phone-number handling — thin wrapper over libphonenumber-js
// (Google's libphonenumber, maintained JS port, max metadata).
//
// Rules enforced here (product spec section 1):
//   - E.164 is stored as a STRING (leading +), never a number type.
//   - Display formatting is derived, never hand-edited.
//   - Extensions are kept in a separate field, never folded into E.164.
//   - A number that parses is NOT evidence of identity or ownership —
//     this module says nothing about who owns a number.
//   - Invalid input returns an actionable, plain-language reason.

import {
  parsePhoneNumberFromString,
  isValidPhoneNumber,
} from "libphonenumber-js/max";

/**
 * Normalize raw user input.
 * @returns {{ok:true, e164:string, display:string, country:string, ext:string|null}
 *          | {ok:false, reason:string}}
 */
export function normalizePhone(raw, defaultCountry = "US") {
  if (raw == null || String(raw).trim() === "") {
    return { ok: false, reason: "Enter a phone number." };
  }
  const input = String(raw).trim();
  // Split a trailing extension ("ext 12", "x12", ",12") off first — it is
  // stored separately and never becomes part of the E.164 value.
  let ext = null;
  let main = input;
  const extMatch = input.match(/(?:ext\.?|x|,|;)\s*(\d{1,6})\s*$/i);
  if (extMatch && /\d/.test(input.slice(0, extMatch.index))) {
    ext = extMatch[1];
    main = input.slice(0, extMatch.index).trim();
  }

  let parsed;
  try {
    parsed = parsePhoneNumberFromString(main, defaultCountry);
  } catch {
    parsed = null;
  }
  if (!parsed) {
    return {
      ok: false,
      reason: "That doesn't look like a phone number. Check the digits, or pick the right country.",
    };
  }
  if (!parsed.isValid()) {
    const digits = (parsed.nationalNumber || "").length;
    const country = parsed.country || defaultCountry;
    return {
      ok: false,
      reason: country === "US"
        ? `This looks like a US number with ${digits} digits — US numbers have 10 digits (plus the +1 country code).`
        : `This number doesn't match the pattern for ${country}. Check the digits or choose a different country.`,
    };
  }
  return {
    ok: true,
    e164: parsed.number, // E.164 string, e.g. "+14345550123"
    display: parsed.formatInternational(),
    country: parsed.country || defaultCountry,
    ext: ext ?? parsed.ext ?? null,
  };
}

export function isValid(raw, defaultCountry = "US") {
  try {
    return isValidPhoneNumber(String(raw ?? ""), defaultCountry);
  } catch {
    return false;
  }
}

/** Digits-only comparison key for search (never used for identity). */
export function digitsOf(value) {
  return String(value ?? "").replace(/\D/g, "");
}

/** Two stored numbers are "the same number" iff their E.164 matches. */
export function sameNumber(aE164, bE164) {
  return Boolean(aE164) && aE164 === bE164;
}
