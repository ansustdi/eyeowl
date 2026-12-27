'use strict';
const $ = (id) => document.getElementById(id);
const TABS = ['home', 'breaks', 'behavior', 'hours', 'general'];
let state;
let tab = 'home';

const t = (key) => state.strings[key] ?? key;
const get = (path) => path.split('.').reduce((o, k) => o[k], state.settings);
const dayName = (d) => t('days.short').split(',')[d.weekday];

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

async function save(path, value) {
  const [group, key] = path.split('.');
  await savePatch({ [group]: { [key]: value } });
}

async function savePatch(patch) {
  state = await window.api.saveSettings(patch);
  render();
}

// ---------- controls ----------

function row(path, label, control, { hint, error, off } = {}) {
  const id = `f-${path}`;
  const input = control.matches('input,select,button') ? control : control.querySelector('input,select,button');
  input.id = id;
  const text = el('label', { htmlFor: id }, t(label));
  if (hint) text.append(el('small', {}, t(hint)));
  if (error) text.append(el('small', { className: 'error' }, t(error)));
  return el('div', { className: `row${off ? ' off' : ''}` }, text, control);
}

const toggle = (path, disabled = false) => el('input', {
  type: 'checkbox', className: 'switch', checked: get(path), disabled,
  onchange: (e) => save(path, e.target.checked),
});

/** `factor` converts the stored unit to the displayed one (seconds to minutes). */
function number(path, min, max, unit, factor = 1) {
  const input = el('input', {
    type: 'number', min, max, step: factor === 1 ? 1 : 'any', value: get(path) / factor,
    onchange: (e) => {
      const v = e.target.valueAsNumber;
      if (Number.isFinite(v)) save(path, v * factor);
      else render();
    },
  });
  return el('div', { className: 'control' }, input, el('span', { className: 'unit' }, t(unit)));
}

const select = (path, options) => {
  const node = el('select', { onchange: (e) => save(path, e.target.value) },
    ...options.map(([value, label]) => el('option', { value }, label)));
  node.value = get(path);
  return node;
};

const timeInput = (path) => el('input', {
  type: 'time', value: get(path), onchange: (e) => (e.target.value ? save(path, e.target.value) : render()),
});

function keyName(e) {
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
  if (/^F\d{1,2}$/.test(e.code)) return e.code;
  if (/^Arrow/.test(e.code)) return e.code.slice(5);
  return ['Space', 'Home', 'End', 'PageUp', 'PageDown', 'Insert'].includes(e.code) ? e.code : null;
}

function shortcut(path) {
  const mac = state.platform === 'darwin';
  const pretty = (keys) => keys.replace('CommandOrControl', mac ? 'Cmd' : 'Ctrl')
    .replace('Super', mac ? 'Cmd' : 'Super').replaceAll('+', ' + ');
  const idle = () => (get(path) ? pretty(get(path)) : t('set.none'));
  const button = el('button', { className: 'keys', textContent: idle() });
  let recording = false;
  const stop = () => { recording = false; button.textContent = idle(); };
  button.onclick = () => { recording = true; button.textContent = t('set.press'); };
  button.onblur = stop;
  button.onkeydown = (e) => {
    if (!recording || e.key === 'Tab') return;
    e.preventDefault();
    if (e.key === 'Escape') return stop();
    if (e.key === 'Backspace') { stop(); save(path, ''); return; }
    const key = keyName(e);
    const mods = [
      (mac ? e.metaKey : e.ctrlKey) && 'CommandOrControl',
      mac && e.ctrlKey && 'Control',
      e.altKey && 'Alt',
      e.shiftKey && 'Shift',
    ].filter(Boolean);
    // Shift alone would swallow ordinary typing in every app.
    if (!key || !mods.some((m) => m !== 'Shift')) return;
    stop();
    save(path, [...mods, key].join('+'));
  };
  return button;
}

const section = (title, ...rows) => el('section', {}, title && el('h2', {}, t(title)), ...rows);

// ---------- pages ----------

const PRESETS = {
  classic: {
    short: { enabled: true, intervalMin: 10, durationSec: 15 },
    long: { enabled: true, intervalMin: 50, durationSec: 300 },
  },
  rule20: {
    short: { enabled: true, intervalMin: 20, durationSec: 20 },
    long: { enabled: false },
  },
  pomodoro: {
    short: { enabled: false },
    long: { enabled: true, intervalMin: 25, durationSec: 300 },
  },
};
const presetActive = (preset) => Object.entries(preset).every(([group, values]) =>
  Object.entries(values).every(([key, value]) => state.settings[group][key] === value));

const PAGES = {
  home() {
    const { stats } = state;
    const minutes = Math.floor(stats.today.activeMs / 60_000);
    const hours = Math.floor(minutes / 60);
    const active = `${hours ? `${hours} ${t('unit.h')} ` : ''}${minutes % 60} ${t('unit.min')}`;
    const tile = (label, value, hint) => el('div', {},
      el('span', {}, t(label)), el('b', {}, value), el('span', {}, t(hint)));
    const action = (name, label, className = '') =>
      el('button', { className, onclick: () => window.api.action(name) }, t(label));
    const paused = state.snapshot.status === 'paused';
    const inBreak = state.snapshot.status === 'break';
    const buttons = el('div', { className: 'buttons' },
      action('startShort', 'tray.short', 'primary'),
      action('startLong', 'tray.long'),
      action(paused ? 'resume' : 'pause', paused ? 'tray.resume' : 'tray.pause'));
    buttons.querySelectorAll('button').forEach((b) => { b.disabled = inBreak; });

    const week = section('home.week');
    if (stats.week.some((d) => d.short + d.long + d.skipped)) {
      const chart = el('div', { id: 'chart' });
      const cells = (d) => SERIES.map((k) => el('td', {}, String(d[k])));
      week.append(
        el('div', { className: 'legend' }, ...SERIES.map((k) =>
          el('span', {}, el('i', { className: `k-${k}` }), t(`chart.${k}`)))),
        chart,
        el('details', {}, el('summary', {}, t('home.table')),
          el('table', {},
            el('thead', {}, el('tr', {}, el('th', {}, t('chart.day')), ...SERIES.map((k) => el('th', {}, t(`chart.${k}`))))),
            el('tbody', {}, ...stats.week.map((d) => el('tr', {}, el('th', {}, d.date), ...cells(d)))))),
      );
      renderChart(chart, $('tooltip'), stats.week, t, dayName);
    } else {
      week.append(el('p', {}, t('home.empty')));
    }
    return [
      el('section', { id: 'now' }, el('div', {}, el('div', { id: 'status' }), el('div', { id: 'later' })), buttons,
        el('div', { id: 'bar' }, el('div'))),
      el('section', { id: 'tiles' },
        tile('home.compliance', stats.compliance === null ? '–' : `${stats.compliance}%`, 'home.complianceHint'),
        tile('home.streak', String(stats.streak), 'home.streakHint'),
        tile('home.active', active, 'home.activeHint')),
      week,
    ];
  },

  breaks() {
    const { short, long } = state.settings;
    return [
      section('preset.title', el('div', { className: 'presets' }, ...Object.entries(PRESETS).map(([id, preset]) => {
        const b = el('button', { onclick: () => savePatch(preset) },
          el('b', {}, t(`preset.${id}`)), el('small', {}, t(`preset.${id}Hint`)));
        b.setAttribute('aria-pressed', String(presetActive(preset)));
        return b;
      }))),
      section('set.short',
        row('short.enabled', 'set.enabled', toggle('short.enabled')),
        row('short.intervalMin', 'set.interval', number('short.intervalMin', 1, 240, 'unit.min'), { off: !short.enabled }),
        row('short.durationSec', 'set.duration', number('short.durationSec', 5, 120, 'unit.sec'), { off: !short.enabled })),
      section('set.long',
        row('long.enabled', 'set.enabled', toggle('long.enabled')),
        row('long.intervalMin', 'set.interval', number('long.intervalMin', 5, 480, 'unit.min'), { off: !long.enabled }),
        row('long.durationSec', 'set.duration', number('long.durationSec', 0.5, 60, 'unit.min', 60), { off: !long.enabled })),
    ];
  },

  behavior() {
    const { behavior } = state.settings;
    return [
      section('set.warning',
        row('behavior.warnSec', 'set.warnSec', number('behavior.warnSec', 0, 45, 'unit.sec'), { hint: 'set.warnSecHint' }),
        row('behavior.postponeMin', 'set.postponeMin', number('behavior.postponeMin', 1, 30, 'unit.min')),
        row('behavior.maxPostpones', 'set.maxPostpones', number('behavior.maxPostpones', 0, 20, 'unit.times'))),
      section('set.discipline',
        row('behavior.strict', 'set.strict', toggle('behavior.strict'), { hint: 'set.strictHint' }),
        row('behavior.allDisplays', 'set.allDisplays', toggle('behavior.allDisplays'))),
      section('set.smart',
        row('behavior.idleDetection', 'set.idleDetection', toggle('behavior.idleDetection'), { hint: 'set.idleDetectionHint' }),
        row('behavior.idleThresholdSec', 'set.idleThresholdSec', number('behavior.idleThresholdSec', 0.5, 30, 'unit.min', 60), { off: !behavior.idleDetection }),
        row('behavior.deferFullscreen', 'set.deferFullscreen', toggle('behavior.deferFullscreen'))),
    ];
  },

  hours() {
    const { hours } = state.settings;
    const off = !hours.enabled;
    const names = t('days.short').split(',');
    const days = el('div', { className: 'days' }, ...[1, 2, 3, 4, 5, 6, 0].map((d) => {
      const on = hours.days.includes(d);
      const b = el('button', {
        onclick: () => save('hours.days', on ? hours.days.filter((x) => x !== d) : [...hours.days, d]),
      }, names[d]);
      b.setAttribute('aria-pressed', String(on));
      return b;
    }));
    return [section(null,
      row('hours.enabled', 'set.hoursEnabled', toggle('hours.enabled')),
      row('hours.start', 'set.start', timeInput('hours.start'), { off }),
      row('hours.end', 'set.end', timeInput('hours.end'), { off, hint: 'set.endHint' }),
      row('hours.days', 'set.days', days, { off }))];
  },

  general() {
    const error = (name) => (state.shortcutErrors.includes(name) ? 'set.shortcutError' : undefined);
    const volume = el('input', {
      type: 'range', min: 0, max: 100, value: get('sound.volume'),
      onchange: (e) => save('sound.volume', e.target.valueAsNumber),
    });
    return [
      section('set.appearance',
        row('general.language', 'set.language', select('general.language',
          [['auto', t('set.system')], ['mn', 'Монгол'], ['en', 'English']])),
        row('general.theme', 'set.theme', select('general.theme',
          [['system', t('set.system')], ['light', t('theme.light')], ['dark', t('theme.dark')]]))),
      section('set.sound',
        row('sound.enabled', 'set.enabled', toggle('sound.enabled')),
        row('sound.volume', 'set.volume', volume, { off: !state.settings.sound.enabled })),
      section('set.startup',
        row('general.autostart', 'set.autostart', toggle('general.autostart', !state.packaged),
          { hint: state.packaged ? undefined : 'set.autostartDev' })),
      section('set.shortcuts',
        row('shortcuts.breakNow', 'set.breakNow', shortcut('shortcuts.breakNow'),
          { hint: 'set.shortcutHint', error: error('breakNow') }),
        row('shortcuts.togglePause', 'set.togglePause', shortcut('shortcuts.togglePause'),
          { error: error('togglePause') })),
    ];
  },
};

// ---------- rendering ----------

function renderStatus() {
  if (tab !== 'home') return;
  const { snapshot: s, statusText, laterText } = state;
  $('status').textContent = statusText;
  $('later').textContent = laterText;
  const counting = ['working', 'warning'].includes(s.status) && s.next;
  $('bar').firstChild.style.transform = `scaleX(${counting ? 1 - s.next.remainingMs / s.intervalMs : 0})`;
}

function render() {
  document.documentElement.lang = state.lang;
  $('version').textContent = `v${state.version}`;
  $('tooltip').hidden = true;
  $('tabs').replaceChildren(...TABS.map((id) => {
    const b = el('button', { id: `tab-${id}`, role: 'tab', onclick: () => { tab = id; $('panel').scrollTop = 0; render(); } }, t(`tab.${id}`));
    b.setAttribute('aria-selected', String(id === tab));
    return b;
  }));
  // Rebuilding the page must not lose keyboard focus, scroll or the open table.
  const focused = document.activeElement?.id;
  const tableOpen = document.querySelector('details')?.open;
  $('panel').replaceChildren(el('h1', {}, t(`tab.${tab}`)), ...PAGES[tab]());
  if (tableOpen && document.querySelector('details')) document.querySelector('details').open = true;
  if (focused) $(focused)?.focus({ preventScroll: true });
  renderStatus();
}

/** Don't discard a half-typed value when the scheduler changes state. */
const editing = () => document.activeElement?.matches('#panel input[type="number"], #panel input[type="time"], #panel .keys');

(async () => {
  createOwl($('owl'));
  state = await window.api.getState();
  render();
  window.api.onTick((update) => { Object.assign(state, update); renderStatus(); });
  window.api.onState((next) => {
    state = next;
    if (editing()) return;
    render();
  });
})();
