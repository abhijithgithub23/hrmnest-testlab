// ------------------------------------------------------------------
// Run speed (speed plan, user's decisions 2-Dec-2026). Used by server/routes/automation.js when a run starts;
// the Runs page shows the same rule (dashboard/public/js/core.js resolveRunSpeed).
//
// "Automatic" unless a Test Lab Admin picks one:
//   Smoke only                                   → watch       (a window, a short pause between steps: it can be followed)
//   Regression or E2E, or more than BIG_RUN_CASES → background  (no window)
//   anything else                                → fast        (a window, no pauses)
// A run with the speed-ups off (the old way, to compare) → watch, the old default.
// Production: always watch, on one visible browser.
// ------------------------------------------------------------------
const BIG_RUN_CASES = 50;
const SPEED_NAMES = { watch: 'watch (visible, short pauses)', fast: 'fast (visible, no pauses)', background: 'background (no window)' };

function resolveSpeed({ asked, production, phases, cases, speedups }) {
  if (production) return 'watch';
  if (['watch', 'fast', 'background'].includes(asked)) return asked;
  if (!speedups) return 'watch';
  if (phases.length && phases.every((p) => p === 'smoke')) return 'watch';
  if (phases.some((p) => p === 'regression' || p === 'e2e') || cases > BIG_RUN_CASES) return 'background';
  return 'fast';
}

module.exports = { resolveSpeed, SPEED_NAMES, BIG_RUN_CASES };
