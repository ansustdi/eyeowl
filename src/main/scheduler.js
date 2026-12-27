'use strict';
const { EventEmitter } = require('node:events');

// A tick arriving this late means the machine slept: count it as rest, not work.
const SLEEP_GAP_MS = 60_000;
// Avoid a short break right before a long one.
const MERGE_WINDOW_MS = 120_000;
// Shorter natural rests than this much prior work are not worth recording.
const NATURAL_REST_MIN_WORK_MS = 5 * 60_000;

/**
 * Pure break state machine. It never reads the clock or the OS: callers pass
 * `now` and the current activity to tick(), which keeps it fully testable.
 *
 * Events: warning, warning-cancelled, break-start, break-end, natural-rest,
 *         active(ms), change
 */
class Scheduler extends EventEmitter {
  constructor(settings, now) {
    super();
    this.settings = settings;
    this.last = now;
    this.elapsed = { short: 0, long: 0 };
    this.phase = 'working'; // working | warning | break
    this.type = null;
    this.endsAt = 0;
    this.durationMs = 0;
    this.pausedUntil = null; // null | Infinity | timestamp
    this.postpones = 0;
    this.idle = false;
    this.deferred = false;
    this.offHours = false;
  }

  intervalMs(type) { return this.settings[type].intervalMin * 60_000; }
  breakMs(type) { return this.settings[type].durationSec * 1000; }

  updateSettings(settings) {
    this.settings = settings;
    if (this.phase === 'warning' && !settings[this.type].enabled) this.#cancelWarning();
    this.emit('change');
  }

  tick(now, { idleSec = 0, blocked = false, inHours = true } = {}) {
    const dt = Math.max(0, now - this.last);
    this.last = now;
    const before = this.#flags();

    this.#advance(now, dt, idleSec, blocked, inHours);

    if (this.#flags() !== before) this.emit('change');
  }

  #flags() {
    return [this.phase, this.pausedUntil, this.idle, this.deferred, this.offHours].join('|');
  }

  #advance(now, dt, idleSec, blocked, inHours) {
    if (this.phase === 'break') {
      if (now >= this.endsAt) this.#finishBreak('completed');
      return;
    }
    if (this.pausedUntil !== null) {
      if (now < this.pausedUntil) return;
      this.pausedUntil = null;
      return;
    }
    this.offHours = !inHours;
    if (!inHours) {
      this.#cancelWarning();
      this.#reset('long');
      this.idle = this.deferred = false;
      return;
    }
    if (dt > SLEEP_GAP_MS) {
      this.#rest(dt);
      return;
    }
    const { behavior } = this.settings;
    this.idle = behavior.idleDetection && idleSec >= behavior.idleThresholdSec;
    if (this.idle) {
      this.#rest(idleSec * 1000);
      return;
    }

    this.elapsed.short += dt;
    this.elapsed.long += dt;
    if (dt) this.emit('active', dt);

    if (this.phase === 'warning') {
      if (now < this.endsAt) return;
      if (blocked) {
        this.#cancelWarning();
        this.deferred = true;
      } else {
        this.#startBreak(this.type, now);
      }
      return;
    }

    const next = this.next();
    const warnMs = behavior.warnSec * 1000;
    if (!next || next.remainingMs > warnMs) {
      this.deferred = false;
      return;
    }
    if (blocked) {
      this.deferred = true;
      return;
    }
    this.deferred = false;
    if (warnMs === 0) {
      this.#startBreak(next.type, now);
      return;
    }
    this.phase = 'warning';
    this.type = next.type;
    this.endsAt = now + warnMs;
    this.emit('warning', { type: next.type, endsAt: this.endsAt });
  }

  /** The upcoming break, or null when both kinds are disabled. */
  next() {
    const left = (type) => this.settings[type].enabled
      ? Math.max(0, this.intervalMs(type) - this.elapsed[type])
      : Infinity;
    const short = left('short');
    const long = left('long');
    if (short === Infinity && long === Infinity) return null;
    const merge = Math.min(MERGE_WINDOW_MS, this.intervalMs('short') / 2);
    return long <= short + merge
      ? { type: 'long', remainingMs: long }
      : { type: 'short', remainingMs: short };
  }

  /** The long break that follows a pending short one. A long break restarts the short timer, so nothing is known after it. */
  later() {
    if (this.next()?.type !== 'short' || !this.settings.long.enabled) return null;
    return { type: 'long', remainingMs: Math.max(0, this.intervalMs('long') - this.elapsed.long) };
  }

  #reset(type) {
    this.elapsed.short = 0;
    if (type === 'long') this.elapsed.long = 0;
    this.postpones = 0;
  }

  /** Time away from the screen counts as whichever break it was long enough for. */
  #rest(ms) {
    this.#cancelWarning();
    this.deferred = false;
    if (ms >= this.breakMs('long')) {
      if (this.elapsed.long >= NATURAL_REST_MIN_WORK_MS) this.emit('natural-rest');
      this.#reset('long');
    } else if (ms >= this.breakMs('short')) {
      this.#reset('short');
    }
  }

  #cancelWarning() {
    if (this.phase !== 'warning') return;
    this.phase = 'working';
    this.type = null;
    this.emit('warning-cancelled');
  }

  #startBreak(type, now) {
    this.#cancelWarning();
    this.phase = 'break';
    this.type = type;
    this.durationMs = this.breakMs(type);
    this.endsAt = now + this.durationMs;
    this.deferred = false;
    this.emit('break-start', { type, durationMs: this.durationMs, endsAt: this.endsAt });
  }

  #finishBreak(reason) {
    const type = this.type;
    this.phase = 'working';
    this.type = null;
    if (reason !== 'postponed') this.#reset(type);
    this.emit('break-end', { type, reason });
  }

  startBreak(type, now) {
    if (this.phase === 'break') return false;
    this.#startBreak(type, now);
    this.last = now;
    this.emit('change');
    return true;
  }

  get canSkip() {
    return this.phase !== 'working' && !this.settings.behavior.strict;
  }

  get canPostpone() {
    const { strict, maxPostpones } = this.settings.behavior;
    if (this.phase === 'working' || (strict && this.phase === 'break')) return false;
    return this.postpones < maxPostpones;
  }

  skip() {
    if (!this.canSkip) return false;
    const type = this.type;
    if (this.phase === 'break') {
      this.#finishBreak('skipped');
    } else {
      this.#cancelWarning();
      this.#reset(type);
      this.emit('break-end', { type, reason: 'skipped' });
    }
    this.emit('change');
    return true;
  }

  postpone() {
    if (!this.canPostpone) return false;
    const type = this.type;
    if (this.phase === 'break') {
      this.#finishBreak('postponed');
    } else {
      this.#cancelWarning();
      this.emit('break-end', { type, reason: 'postponed' });
    }
    this.postpones += 1;
    const delay = this.settings.behavior.postponeMin * 60_000;
    this.elapsed[type] = this.intervalMs(type) - delay;
    // Keep a short break from firing while a long one is on hold.
    if (type === 'long') this.elapsed.short = Math.min(this.elapsed.short, this.intervalMs('short') - delay);
    this.emit('change');
    return true;
  }

  /** @param {number} until timestamp, or Infinity to pause until resumed */
  pause(until) {
    if (this.phase === 'break') return false;
    this.#cancelWarning();
    this.pausedUntil = until;
    this.idle = this.deferred = false;
    this.emit('change');
    return true;
  }

  resume(now) {
    this.pausedUntil = null;
    this.last = now;
    this.emit('change');
  }

  snapshot() {
    const next = this.next();
    let status = this.phase;
    if (status === 'working') {
      if (this.pausedUntil !== null) status = 'paused';
      else if (this.offHours) status = 'offHours';
      else if (this.idle) status = 'idle';
      else if (this.deferred) status = 'deferred';
    }
    return {
      status,
      type: this.type,
      endsAt: this.phase === 'working' ? null : this.endsAt,
      next,
      later: this.later(),
      intervalMs: next && this.intervalMs(next.type),
      pausedUntil: this.pausedUntil === Infinity ? 'forever' : this.pausedUntil,
      canSkip: this.canSkip,
      canPostpone: this.canPostpone,
    };
  }
}

module.exports = { Scheduler };
