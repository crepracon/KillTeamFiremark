// Calculate from the unmodified battle profile each time. Leaving the Matrix
// never needs to undo a change to a weapon or remove a temporary APL effect.
export function effectiveApl(base, effects, insideMatrix) {
  const total = effects.reduce((n, e) => n + (e.delta > 0 ? 1 : e.delta < 0 ? -1 : 0), 0);
  const adjusted = delta => Math.max(0, base + Math.max(-1, Math.min(1, delta)));
  const normal = adjusted(total);
  // Include the Matrix before applying the core ±1 limit. Its own cap of
  // three doesn't cancel a higher APL granted independently.
  return insideMatrix ? Math.max(normal, Math.min(3, adjusted(total + 1))) : normal;
}

export function matrixWeaponRules(rules, insideMatrix) {
  if (!insideMatrix) return rules;
  const existing = /\b(?:accurate|acc)\s*(\d+)\b/i;
  if (existing.test(rules)) {
    // Two sources of Accurate can be treated as Accurate 2.
    return rules.replace(existing, (tag, value) => Number(value) >= 2 ? tag : "Accurate 2");
  }
  return rules?.trim() ? rules + ", Accurate 1" : "Accurate 1";
}
