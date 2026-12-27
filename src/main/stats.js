'use strict';

const KEEP_DAYS = 365;
const EMPTY = { short: 0, long: 0, skipped: 0, postponed: 0, natural: 0, activeMs: 0 };

function dayKey(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

function shiftDays(date, n) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
}

class Stats {
  constructor(data) {
    this.days = {};
    for (const [key, value] of Object.entries(data?.days ?? {})) {
      if (!/^\d{4}-\d\d-\d\d$/.test(key)) continue;
      this.days[key] = { ...EMPTY };
      for (const field of Object.keys(EMPTY)) {
        if (Number.isFinite(value?.[field])) this.days[key][field] = value[field];
      }
    }
    this.dirty = false;
  }

  add(field, amount = 1, date = new Date()) {
    const key = dayKey(date);
    if (!this.days[key]) {
      this.days[key] = { ...EMPTY };
      const oldest = dayKey(shiftDays(date, -KEEP_DAYS));
      for (const k of Object.keys(this.days)) if (k < oldest) delete this.days[k];
    }
    this.days[key][field] += amount;
    this.dirty = true;
  }

  summary(date = new Date()) {
    const at = (n) => {
      const d = shiftDays(date, n);
      return { date: dayKey(d), weekday: d.getDay(), ...(this.days[dayKey(d)] ?? EMPTY) };
    };
    const week = Array.from({ length: 7 }, (_, i) => at(i - 6));
    const taken = week.reduce((s, d) => s + d.short + d.long, 0);
    const skipped = week.reduce((s, d) => s + d.skipped, 0);

    // Unused days (weekends, holidays) neither extend nor end the streak.
    let streak = 0;
    for (let i = 0; i > -KEEP_DAYS; i--) {
      const d = at(i);
      const done = d.short + d.long;
      if (done + d.skipped === 0) continue;
      if (done <= d.skipped) {
        if (i === 0) continue; // today can still recover
        break;
      }
      streak++;
    }
    return {
      today: week[6],
      week,
      compliance: taken + skipped ? Math.round((taken / (taken + skipped)) * 100) : null,
      streak,
    };
  }

  toJSON() { return { days: this.days }; }
}

module.exports = { Stats, dayKey };
