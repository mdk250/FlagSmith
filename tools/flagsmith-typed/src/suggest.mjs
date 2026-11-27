// "Did you mean ...?" suggestions for mistyped flag and event names.

/** Lowercase and drop separators, so checkoutCompleted == checkout_completed == checkout-completed. */
export const canonical = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

export function levenshtein(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Returns the closest candidate, or null if nothing is plausibly what was meant. */
export function suggest(input, candidates) {
  const c = canonical(input);
  let best = null;
  let bestScore = Infinity;
  for (const cand of candidates) {
    if (cand === input) return null;
    const k = canonical(cand);
    let score;
    if (k === c) score = 0;                                   // only separators/case differ
    else if (k.startsWith(c) || c.startsWith(k)) score = 1;    // e.g. checkout_button -> checkout_button_copy
    else {
      const d = levenshtein(c, k);
      score = d <= Math.max(2, Math.floor(k.length / 4)) ? 1 + d : Infinity;
    }
    if (score < bestScore || (score === bestScore && cand < best)) { best = cand; bestScore = score; }
  }
  return bestScore === Infinity ? null : best;
}
