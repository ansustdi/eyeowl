'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { normalize, inWorkHours, readJson, writeJson } = require('../src/main/settings');
const { Stats } = require('../src/main/stats');
const { STRINGS } = require('../src/main/i18n');
const { planSteps, EXERCISES, TIPS } = require('../src/main/content');
const { parseArgs } = require('../src/main/cli');

test('normalize clamps, rejects wrong types and unknown keys', () => {
  const s = normalize({ short: { intervalMin: 9999, durationSec: 'x', evil: 1 }, general: { theme: 'pink' }, junk: {} });
  assert.equal(s.short.intervalMin, 240);
  assert.equal(s.short.durationSec, 15);
  assert.equal(s.short.evil, undefined);
  assert.equal(s.general.theme, 'system');
  assert.equal(s.junk, undefined);
});

test('normalize applies a patch on top of current values', () => {
  const base = normalize({ long: { intervalMin: 90 } });
  const s = normalize({ short: { intervalMin: 20 } }, base);
  assert.equal(s.long.intervalMin, 90);
  assert.equal(s.short.intervalMin, 20);
});

test('work hours, including overnight shifts', () => {
  const at = (day, h) => new Date(2026, 0, 4 + day, h); // 4 Jan 2026 is a Sunday
  const day = { enabled: true, start: '09:00', end: '18:00', days: [1] };
  assert.equal(inWorkHours(day, at(1, 9)), true);
  assert.equal(inWorkHours(day, at(1, 18)), false);
  assert.equal(inWorkHours(day, at(2, 10)), false);
  const night = { ...day, start: '22:00', end: '06:00' };
  assert.equal(inWorkHours(night, at(1, 23)), true);
  assert.equal(inWorkHours(night, at(2, 5)), true);
  assert.equal(inWorkHours(night, at(1, 5)), false);
  assert.equal(inWorkHours({ ...day, enabled: false }, at(0, 3)), true);
});

test('stats: compliance, streak across unused days, reload', () => {
  const s = new Stats();
  const d = (n) => new Date(2026, 0, n);
  s.add('skipped', 5, d(5));
  s.add('short', 3, d(6));
  s.add('long', 2, d(9));
  s.add('skipped', 1, d(10));
  const sum = s.summary(d(10));
  assert.equal(sum.streak, 2);
  assert.equal(sum.week.length, 7);
  assert.equal(sum.compliance, 45); // 5 of 11
  assert.deepEqual(new Stats(JSON.parse(JSON.stringify(s))).summary(d(10)), sum);
  assert.equal(new Stats().summary().compliance, null);
});

test('corrupt files are kept aside', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyeowl-'));
  const file = path.join(dir, 's.json');
  fs.writeFileSync(file, '{oops');
  assert.equal(readJson(file), null);
  assert.ok(fs.existsSync(`${file}.corrupt`));
  writeJson(file, { a: 1 });
  assert.deepEqual(readJson(file), { a: 1 });
  fs.rmSync(dir, { recursive: true });
});

test('languages have the same keys and cover all content', () => {
  assert.deepEqual(Object.keys(STRINGS.mn).sort(), Object.keys(STRINGS.en).sort());
  for (const id of EXERCISES) assert.ok(STRINGS.en[`ex.${id}`], id);
  for (const id of TIPS) assert.ok(STRINGS.en[`tip.${id}`], id);
});

test('break plans always have steps', () => {
  assert.equal(planSteps('short', 5000).length, 1);
  assert.equal(planSteps('long', 300_000).length, 12);
  assert.ok(planSteps('long', 3_600_000).every(Boolean));
});

test('command line', () => {
  assert.deepEqual(parseArgs(['x', '--pause=30']), { name: 'pause', minutes: 30 });
  assert.deepEqual(parseArgs(['x', '--long-break']), { name: 'break', type: 'long' });
  assert.equal(parseArgs(['x', '.']), null);
});
