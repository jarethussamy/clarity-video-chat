// Local search benchmark: 5,000 synthetic contacts, name + digit search.
// Target from spec: < 100 ms per query on this machine class.
import { digitsOf } from "../src/phone/phone.mjs";
const N = 5000;
const contacts = Array.from({length: N}, (_, i) => ({
  id: `c${i}`, name: `Person ${i} Testington`,
  phone: `+1434555${String(1000 + i).slice(-4)}`,
}));
const idx = contacts.map(c => ({ c, name: c.name.toLowerCase(), digits: digitsOf(c.phone) }));
function search(q) {
  const ql = q.toLowerCase(), qd = digitsOf(q);
  return idx.filter(e => e.name.includes(ql) || (qd.length >= 3 && e.digits.includes(qd)));
}
for (const q of ["Person 4999", "5550199", "Testington"]) {
  const t0 = performance.now(); const r = search(q); const dt = performance.now() - t0;
  console.log(`search "${q}": ${r.length} hit(s) in ${dt.toFixed(2)} ms`);
}
