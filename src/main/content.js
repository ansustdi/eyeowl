'use strict';

// Ids map to i18n keys; exercises also map to an owl motion in renderer/owl.js.
const EXERCISES = ['horizontal', 'vertical', 'diagonal', 'circle', 'eight', 'blink', 'squeeze', 'far', 'close'];
const TIPS = ['stand', 'neck', 'shoulders', 'window', 'water', 'palming', 'wrists', 'walk'];

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Choose what to show during a break; each step gets equal time. */
function planSteps(type, durationMs) {
  const exercises = shuffle(EXERCISES).map((id) => ({ kind: 'exercise', id }));
  if (type === 'short') {
    return exercises.slice(0, Math.min(exercises.length, Math.max(1, Math.floor(durationMs / 10_000))));
  }
  const tips = shuffle(TIPS).map((id) => ({ kind: 'tip', id }));
  const count = Math.max(1, Math.round(durationMs / 25_000));
  return Array.from({ length: count }, (_, i) => {
    const pool = i % 2 ? exercises : tips;
    return pool[Math.floor(i / 2) % pool.length];
  });
}

module.exports = { planSteps, EXERCISES, TIPS };
