'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Scheduler } = require('../src/main/scheduler');
const { normalize } = require('../src/main/settings');

const MIN = 60;

function setup(patch = {}) {
  const s = new Scheduler(normalize(patch), 0);
  const log = [];
  let now = 0;
  for (const e of ['warning', 'warning-cancelled', 'break-start', 'natural-rest']) {
    s.on(e, (d) => log.push(d?.type ? `${e}:${d.type}` : e));
  }
  s.on('break-end', (d) => log.push(`end:${d.type}:${d.reason}`));
  return {
    s, log,
    get now() { return now; },
    run(sec, env) { for (let i = 0; i < sec; i++) s.tick(now += 1000, env); },
    jump(sec, env) { s.tick(now += sec * 1000, env); },
  };
}

test('warns, breaks, then starts the next cycle', () => {
  const h = setup();
  h.run(10 * MIN - 21);
  assert.deepEqual(h.log, []);
  h.run(1);
  assert.deepEqual(h.log, ['warning:short']);
  h.run(20);
  assert.equal(h.s.phase, 'break');
  h.run(15);
  assert.equal(h.log.at(-1), 'end:short:completed');
  assert.equal(h.s.next().remainingMs, 10 * MIN * 1000);
});

test('long break replaces the short break due at the same time', () => {
  const h = setup();
  h.run(52 * MIN);
  const starts = h.log.filter((l) => l.startsWith('break-start'));
  assert.deepEqual(starts, [...Array(4).fill('break-start:short'), 'break-start:long']);
});

test('reports the long break that follows a short one', () => {
  const h = setup();
  h.run(5 * MIN);
  assert.deepEqual(h.s.snapshot().later, { type: 'long', remainingMs: 45 * MIN * 1000 });
  const longOnly = setup({ short: { enabled: false } });
  assert.equal(longOnly.s.snapshot().later, null);
  const shortOnly = setup({ long: { enabled: false } });
  assert.equal(shortOnly.s.snapshot().later, null);
});

test('no warning when warnSec is 0', () => {
  const h = setup({ behavior: { warnSec: 0 } });
  h.run(10 * MIN);
  assert.deepEqual(h.log, ['break-start:short']);
});

test('being idle cancels a warning and counts as rest', () => {
  const h = setup();
  h.run(10 * MIN - 10);
  h.run(1, { idleSec: 120 });
  assert.equal(h.log.at(-1), 'warning-cancelled');
  assert.equal(h.s.elapsed.short, 0);
  assert.ok(h.s.elapsed.long > 0);
  h.run(1, { idleSec: 300 });
  h.run(5, { idleSec: 305 });
  assert.equal(h.log.filter((l) => l === 'natural-rest').length, 1);
  assert.equal(h.s.elapsed.long, 0);
});

test('system sleep counts as rest, not work', () => {
  const h = setup();
  h.run(8 * MIN);
  h.jump(3600);
  assert.equal(h.s.phase, 'working');
  assert.deepEqual(h.s.elapsed, { short: 0, long: 0 });
});

test('sleeping through a break completes it', () => {
  const h = setup();
  h.s.startBreak('long', h.now);
  h.jump(3600);
  assert.equal(h.log.at(-1), 'end:long:completed');
});

test('full screen defers the break until it ends', () => {
  const h = setup();
  h.run(12 * MIN, { blocked: true });
  assert.deepEqual(h.log, []);
  assert.equal(h.s.snapshot().status, 'deferred');
  h.run(1);
  assert.deepEqual(h.log, ['warning:short']);
  h.run(20);
  assert.equal(h.s.phase, 'break');
});

test('full screen entered during the warning defers too', () => {
  const h = setup();
  h.run(10 * MIN - 5);
  h.run(30, { blocked: true });
  assert.deepEqual(h.log, ['warning:short', 'warning-cancelled']);
});

test('postpone delays by the configured time and is limited', () => {
  const h = setup({ behavior: { maxPostpones: 1 } });
  h.run(10 * MIN - 20);
  assert.equal(h.s.postpone(), true);
  assert.equal(h.s.next().remainingMs, 3 * MIN * 1000);
  h.run(3 * MIN - 20);
  assert.equal(h.s.phase, 'warning');
  assert.equal(h.s.postpone(), false);
});

test('postponing a long break does not let a short one in first', () => {
  const h = setup();
  h.run(9 * MIN);
  h.s.startBreak('long', h.now);
  h.s.postpone();
  assert.equal(h.s.next().type, 'long');
  h.run(3 * MIN);
  assert.equal(h.log.at(-1), 'break-start:long');
});

test('postpone longer than the interval stays consistent', () => {
  const h = setup({ short: { intervalMin: 1 }, behavior: { postponeMin: 5 } });
  h.run(50);
  h.s.postpone();
  assert.equal(h.s.next().remainingMs, 5 * MIN * 1000);
});

test('strict mode refuses to skip or leave a break', () => {
  const h = setup({ behavior: { strict: true } });
  h.run(10 * MIN - 10);
  assert.equal(h.s.skip(), false);
  assert.equal(h.s.canPostpone, true);
  h.run(15);
  assert.equal(h.s.phase, 'break');
  assert.equal(h.s.skip(), false);
  assert.equal(h.s.postpone(), false);
});

test('skip restarts the interval', () => {
  const h = setup();
  h.run(10 * MIN - 10);
  h.s.skip();
  assert.deepEqual(h.log.slice(-2), ['warning-cancelled', 'end:short:skipped']);
  assert.equal(h.s.next().remainingMs, 10 * MIN * 1000);
});

test('timed pause resumes by itself; a manual break works while paused', () => {
  const h = setup();
  h.s.pause(30 * MIN * 1000);
  h.run(20 * MIN);
  assert.equal(h.s.snapshot().status, 'paused');
  h.s.startBreak('short', h.now);
  h.run(15);
  assert.equal(h.s.snapshot().status, 'paused');
  h.run(10 * MIN);
  assert.equal(h.s.snapshot().status, 'working');
});

test('off hours stop the timers', () => {
  const h = setup();
  h.run(9 * MIN);
  h.run(20 * MIN, { inHours: false });
  assert.deepEqual(h.log, []);
  assert.equal(h.s.elapsed.short, 0);
});

test('nothing happens with both breaks disabled', () => {
  const h = setup({ short: { enabled: false }, long: { enabled: false } });
  h.run(60 * MIN);
  assert.deepEqual(h.log, []);
  assert.equal(h.s.snapshot().next, null);
});
