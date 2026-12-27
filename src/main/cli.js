'use strict';

/** Commands also reach an already running instance, e.g. from desktop hotkeys. */
function parseArgs(argv) {
  for (const arg of argv) {
    if (arg === '--short-break') return { name: 'break', type: 'short' };
    if (arg === '--long-break') return { name: 'break', type: 'long' };
    if (arg === '--resume') return { name: 'resume' };
    if (arg === '--hidden') return { name: 'hidden' };
    const pause = arg.match(/^--pause(?:=(\d{1,5}))?$/);
    if (pause) return { name: 'pause', minutes: Number(pause[1] ?? 0) };
  }
  return null;
}

module.exports = { parseArgs };
