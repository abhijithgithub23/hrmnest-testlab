// ------------------------------------------------------------------
// Branch time for clock cases (tester, 1-Dec-2026): "attendance is marked according to the time zone of the
// employee's branch — so change the time zone and move the employee to that branch". Instead of waiting for
// 08:30 IST, the run gives a QA branch the time zone where it is 08:30 NOW, and moves the employee there.
//
// Pure JavaScript (no Playwright): used by the step runner (tests/manual/step-cases.spec.js) and checked by
// scripts/validate.js.
// ------------------------------------------------------------------

/** "(UTC+05:30) Asia/Kolkata" → 330 minutes; null when the text has no UTC/GMT offset. */
function offsetOf(label) {
  // also a BARE offset ("+07:00", "-08:00") as old builds saved it (2-Dec-2026: fixed-offset branches)
  const m = String(label).match(/(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?/i) || String(label).match(/^\s*\(?\s*([+-])(\d{1,2}):?(\d{2})\s*\)?\s*$/);
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
}

const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/**
 * The time-zone option whose local time NOW is closest to `time` ("08:30"), at most `maxDiff` minutes away
 * (just before the time wins a tie). Returns { option, offset, local: "08:27", diff: -3, dayShift } or null.
 * dayShift = how many days the branch's date moves compared with `fromOffset` (−1 = back into yesterday).
 */
function pickZone(options, time, { now = new Date(), maxDiff = 20, fromOffset = null } = {}) {
  const [h, m] = String(time).split(':').map(Number);
  const target = h * 60 + m;
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const dateAt = (off) => new Date(now.getTime() + off * 60_000).toISOString().slice(0, 10);
  const best = options
    .map((option) => {
      const offset = offsetOf(option);
      if (offset === null) return null;
      const local = ((utcMin + offset) % 1440 + 1440) % 1440;
      let diff = local - target;
      if (diff > 720) diff -= 1440;
      if (diff < -720) diff += 1440;
      return { option, offset, localMin: local, diff };
    })
    .filter(Boolean)
    .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff) || a.diff - b.diff)[0];
  if (!best || Math.abs(best.diff) > maxDiff) return null;
  const dayShift = fromOffset === null ? 0 : Math.round((Date.parse(dateAt(best.offset)) - Date.parse(dateAt(fromOffset))) / 86_400_000);
  return { option: best.option, offset: best.offset, local: hhmm(best.localMin), diff: best.diff, dayShift };
}

/** Putting a branch back from `chosenOffset` to `originalOffset` now would move its date backwards (re-open a closed day). */
function restoreGoesBack(originalOffset, chosenOffset, now = new Date()) {
  const dateAt = (off) => new Date(now.getTime() + off * 60_000).toISOString().slice(0, 10);
  return originalOffset === null || dateAt(originalOffset) < dateAt(chosenOffset);
}

module.exports = { offsetOf, pickZone, restoreGoesBack };
