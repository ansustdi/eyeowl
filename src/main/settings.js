'use strict';
const fs = require('node:fs');

const int = (def, min, max) => ({
  def,
  ok: (v) => Number.isFinite(v),
  fix: (v) => Math.min(max, Math.max(min, Math.round(v))),
});
const bool = (def) => ({ def, ok: (v) => typeof v === 'boolean' });
const oneOf = (def, ...values) => ({ def, ok: (v) => values.includes(v) });
const match = (def, re) => ({ def, ok: (v) => typeof v === 'string' && re.test(v) });
const time = (def) => match(def, /^([01]\d|2[0-3]):[0-5]\d$/);
const accelerator = (def) => match(def, /^$|^([A-Za-z]+\+)+[A-Za-z0-9]+$/);

const SCHEMA = {
  short: { enabled: bool(true), intervalMin: int(10, 1, 240), durationSec: int(15, 5, 120) },
  long: { enabled: bool(true), intervalMin: int(50, 5, 480), durationSec: int(300, 30, 3600) },
  behavior: {
    warnSec: int(20, 0, 45),
    postponeMin: int(3, 1, 30),
    maxPostpones: int(3, 0, 20),
    strict: bool(false),
    idleDetection: bool(true),
    idleThresholdSec: int(120, 30, 1800),
    deferFullscreen: bool(true),
    allDisplays: bool(true),
  },
  hours: {
    enabled: bool(false),
    start: time('09:00'),
    end: time('18:00'),
    days: {
      def: [1, 2, 3, 4, 5],
      ok: (v) => Array.isArray(v) && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
      fix: (v) => [...new Set(v)].sort(),
    },
  },
  sound: { enabled: bool(true), volume: int(40, 0, 100) },
  shortcuts: {
    breakNow: accelerator('CommandOrControl+Alt+Shift+B'),
    togglePause: accelerator('CommandOrControl+Alt+Shift+P'),
  },
  general: {
    language: oneOf('auto', 'auto', 'mn', 'en'),
    theme: oneOf('system', 'system', 'light', 'dark'),
    autostart: bool(false),
  },
};

/** Build a complete, valid settings object from untrusted input. */
function normalize(input, base) {
  const out = {};
  for (const [group, fields] of Object.entries(SCHEMA)) {
    out[group] = {};
    for (const [key, rule] of Object.entries(fields)) {
      const value = input?.[group]?.[key];
      const fallback = base ? base[group][key] : structuredClone(rule.def);
      out[group][key] = rule.ok(value) ? (rule.fix ? rule.fix(value) : value) : fallback;
    }
  }
  return out;
}

function inWorkHours(hours, date) {
  if (!hours.enabled) return true;
  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const start = minutes(hours.start);
  const end = minutes(hours.end);
  const now = date.getHours() * 60 + date.getMinutes();
  const today = date.getDay();
  if (start === end) return hours.days.includes(today);
  if (start < end) return hours.days.includes(today) && now >= start && now < end;
  // Overnight shift: after midnight it still belongs to the previous day.
  if (now >= start) return hours.days.includes(today);
  return now < end && hours.days.includes((today + 6) % 7);
}

/** Read JSON, keeping an unreadable file aside instead of overwriting it. */
function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    try { fs.renameSync(file, `${file}.corrupt`); } catch { /* keep going with defaults */ }
    return null;
  }
}

/** Write via a temp file so a crash cannot leave half a file. */
function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { normalize, inWorkHours, readJson, writeJson };
