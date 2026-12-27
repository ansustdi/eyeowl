'use strict';
const path = require('node:path');
const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeTheme, powerMonitor, screen } = require('electron');
const { Scheduler } = require('./scheduler');
const { Stats } = require('./stats');
const { normalize, inWorkHours, readJson, writeJson } = require('./settings');
const { isFullscreenBusy } = require('./fullscreen');
const { setAutostart } = require('./autostart');
const { planSteps } = require('./content');
const { parseArgs } = require('./cli');
const i18n = require('./i18n');

const IS_MAC = process.platform === 'darwin';
const IS_LINUX = process.platform === 'linux';
const RENDERER = path.join(__dirname, '..', 'renderer');
const ASSETS = path.join(__dirname, '..', '..', 'assets');
const dataFile = (name) => path.join(app.getPath('userData'), name);

let settings, stats, scheduler, tray;
let settingsWin = null;
let warnWin = null;
let breakWins = [];
let currentBreak = null;
let quitting = false;
let shortcutErrors = [];
const blocker = { value: false, checkedAt: 0, running: false };

const lang = () => i18n.resolve(settings.general.language, app.getLocale());
const t = (key, vars) => i18n.translate(lang(), key, vars);
const send = (win, channel, data) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
};

// ---------- windows ----------

function createWindow(page, options) {
  const win = new BrowserWindow({
    show: false,
    icon: path.join(ASSETS, 'icon.png'),
    autoHideMenuBar: true,
    ...options,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Windows shutdown must not be held up by our close handlers.
  win.on('query-session-end', () => { quitting = true; });
  win.loadFile(path.join(RENDERER, page));
  return win;
}

function openSettings() {
  if (settingsWin) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = createWindow('settings.html', {
    width: 900, height: 680, minWidth: 680, minHeight: 480, title: 'EyeOwl',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#12171f' : '#f3f6f7',
  });
  settingsWin.once('ready-to-show', () => settingsWin?.show());
  settingsWin.on('closed', () => { settingsWin = null; });
}

const OVERLAY = {
  frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
  fullscreenable: IS_LINUX, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
};

function floatAboveAll(win) {
  win.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform !== 'win32') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  }
}

function openBreakWindows() {
  const primary = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const displays = settings.behavior.allDisplays ? screen.getAllDisplays() : [primary];
  breakWins = displays.map((display) => {
    const isPrimary = display.id === primary.id;
    const win = createWindow('break.html', {
      ...OVERLAY,
      ...display.bounds,
      enableLargerThanScreen: IS_MAC,
      fullscreen: IS_LINUX,
      backgroundColor: '#0d1f26',
      thickFrame: false,
      title: 'EyeOwl',
    });
    // Creation clips the size to the work area, which would leave the taskbar visible.
    if (!IS_LINUX) win.setBounds(display.bounds);
    win.isPrimaryBreak = isPrimary;
    floatAboveAll(win);
    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      if (!isPrimary) return win.showInactive();
      win.show();
      win.focus();
    });
    win.on('close', (e) => {
      if (quitting) return;
      e.preventDefault();
      scheduler.skip(); // refused in strict mode
    });
    win.webContents.on('before-input-event', (e, input) => {
      if (settings.behavior.strict && (input.meta || input.control || input.alt)) e.preventDefault();
    });
    return win;
  });
}

function closeBreakWindows(delay = 0) {
  const wins = breakWins;
  breakWins = [];
  const destroy = () => wins.forEach((w) => { if (!w.isDestroyed()) w.destroy(); });
  if (delay) setTimeout(destroy, delay);
  else destroy();
}

function openWarning() {
  const { workArea: a } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const width = 380, height = 168, gap = 16;
  warnWin = createWindow('warning.html', {
    ...OVERLAY, width, height,
    x: a.x + a.width - width - gap,
    y: IS_MAC ? a.y + gap : a.y + a.height - height - gap,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b212b' : '#ffffff',
    title: 'EyeOwl',
  });
  const win = warnWin;
  floatAboveAll(win);
  win.once('ready-to-show', () => { if (!win.isDestroyed()) win.showInactive(); });
  win.on('closed', () => { if (warnWin === win) warnWin = null; });
}

function closeWarning() {
  const win = warnWin;
  warnWin = null;
  if (win && !win.isDestroyed()) win.destroy();
}

function onDisplaysChanged() {
  if (!breakWins.length) return;
  currentBreak.silent = true; // don't replay the chime
  const old = breakWins;
  openBreakWindows();
  old.forEach((w) => { if (!w.isDestroyed()) w.destroy(); });
}

// ---------- tray ----------

function formatLeft(ms) {
  const s = Math.ceil(ms / 1000);
  const p = (n) => String(n).padStart(2, '0');
  return s >= 3600
    ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`
    : `${Math.floor(s / 60)}:${p(s % 60)}`;
}

function statusText(snap) {
  if (snap.status === 'working' || snap.status === 'warning') {
    if (!snap.next) return t('status.disabled');
    return t(`status.next.${snap.next.type}`, { time: formatLeft(snap.next.remainingMs) });
  }
  if (snap.status === 'paused' && snap.pausedUntil !== 'forever') {
    const time = new Date(snap.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return t('status.pausedUntil', { time });
  }
  return t(`status.${snap.status}`);
}

function laterText(snap) {
  if (!snap.later || !['working', 'warning'].includes(snap.status)) return '';
  return t(`status.next.${snap.later.type}`, { time: formatLeft(snap.later.remainingMs) });
}

const trayTip = (snap) => ['EyeOwl', statusText(snap), laterText(snap)].filter(Boolean).join('\n');

function trayImage(paused) {
  return path.join(ASSETS, `tray${paused ? '-paused' : ''}${IS_MAC ? 'Template' : ''}.png`);
}

function endOfDay() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

function refreshTray() {
  if (!tray) return;
  const snap = scheduler.snapshot();
  const paused = snap.status === 'paused';
  const inBreak = snap.status === 'break';
  const pauseFor = (min) => () => scheduler.pause(Date.now() + min * 60_000);
  tray.setImage(trayImage(paused || snap.status === 'offHours'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('tray.short'), enabled: !inBreak, click: () => startBreak('short') },
    { label: t('tray.long'), enabled: !inBreak, click: () => startBreak('long') },
    { type: 'separator' },
    paused
      ? { label: t('tray.resume'), click: () => scheduler.resume(Date.now()) }
      : {
        label: t('tray.pause'),
        enabled: !inBreak,
        submenu: [
          { label: t('pause.30'), click: pauseFor(30) },
          { label: t('pause.60'), click: pauseFor(60) },
          { label: t('pause.120'), click: pauseFor(120) },
          { label: t('pause.day'), click: () => scheduler.pause(endOfDay()) },
          { label: t('pause.forever'), click: () => scheduler.pause(Infinity) },
        ],
      },
    { type: 'separator' },
    { label: t('tray.settings'), click: openSettings },
    { label: t('tray.quit'), enabled: !(inBreak && settings.behavior.strict), click: () => app.quit() },
  ]));
  tray.setToolTip(trayTip(snap));
}

// ---------- commands ----------

const startBreak = (type) => scheduler.startBreak(type, Date.now());

function togglePause() {
  if (scheduler.pausedUntil === null) scheduler.pause(Infinity);
  else scheduler.resume(Date.now());
}

function runCommand(cmd) {
  switch (cmd?.name) {
    case 'break': startBreak(cmd.type); break;
    case 'pause': scheduler.pause(cmd.minutes ? Date.now() + cmd.minutes * 60_000 : Infinity); break;
    case 'resume': scheduler.resume(Date.now()); break;
    case 'hidden': break;
    default: openSettings();
  }
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  shortcutErrors = [];
  const actions = { breakNow: () => startBreak('short'), togglePause };
  for (const [name, action] of Object.entries(actions)) {
    const keys = settings.shortcuts[name];
    if (!keys) continue;
    let ok = false;
    try { ok = globalShortcut.register(keys, action); } catch { /* invalid combination */ }
    if (!ok) shortcutErrors.push(name);
  }
}

function applySettings(previous) {
  nativeTheme.themeSource = settings.general.theme;
  const changed = (group) => JSON.stringify(previous?.[group]) !== JSON.stringify(settings[group]);
  if (changed('shortcuts')) registerShortcuts();
  if (previous && previous.general.autostart !== settings.general.autostart) setAutostart(settings.general.autostart);
  scheduler.updateSettings(settings);
}

function save(name, data) {
  try { writeJson(dataFile(name), data); } catch (err) { console.error(`Cannot save ${name}:`, err.message); }
}

function fullState() {
  return {
    settings,
    snapshot: scheduler.snapshot(),
    statusText: statusText(scheduler.snapshot()),
    laterText: laterText(scheduler.snapshot()),
    stats: stats.summary(),
    strings: i18n.strings(lang()),
    lang: lang(),
    platform: process.platform,
    packaged: app.isPackaged,
    version: app.getVersion(),
    shortcutErrors,
  };
}

function setupIpc() {
  const handle = (channel, fn) => ipcMain.handle(channel, (event, arg) => {
    if (!event.senderFrame?.url.startsWith('file://')) throw new Error('Untrusted sender');
    return fn(arg, event);
  });
  handle('state', fullState);
  handle('save-settings', (patch) => {
    const previous = settings;
    settings = normalize(patch, previous);
    save('settings.json', settings);
    applySettings(previous);
    return fullState();
  });
  handle('break-info', (_, event) => ({
    ...currentBreak,
    primary: BrowserWindow.fromWebContents(event.sender)?.isPrimaryBreak ?? false,
    canSkip: scheduler.canSkip,
    canPostpone: scheduler.canPostpone,
    postponeMin: settings.behavior.postponeMin,
    sound: settings.sound,
    strings: i18n.strings(lang()),
    lang: lang(),
  }));
  const actions = {
    skip: () => scheduler.skip(),
    postpone: () => scheduler.postpone(),
    startShort: () => startBreak('short'),
    startLong: () => startBreak('long'),
    startPending: () => scheduler.type && startBreak(scheduler.type),
    pause: () => scheduler.pause(Infinity),
    resume: () => scheduler.resume(Date.now()),
  };
  handle('action', (name) => {
    if (Object.hasOwn(actions, name)) actions[name]();
  });
}

// ---------- scheduling ----------

/** Detection spawns a process, so only look when a break is imminent. */
function pollFullscreen(now) {
  const snap = scheduler.snapshot();
  const active = ['working', 'warning', 'deferred'].includes(snap.status);
  const soon = active && snap.next
    && snap.next.remainingMs <= (settings.behavior.warnSec + 15) * 1000;
  if (!settings.behavior.deferFullscreen || !soon) {
    blocker.value = false;
    blocker.checkedAt = 0;
    return;
  }
  const every = snap.status === 'deferred' ? 30_000 : 10_000;
  if (blocker.running || now - blocker.checkedAt < every) return;
  blocker.running = true;
  blocker.checkedAt = now;
  isFullscreenBusy()
    .then((busy) => { blocker.value = busy; }, () => { blocker.value = false; })
    .finally(() => { blocker.running = false; });
}

function tick() {
  const now = Date.now();
  pollFullscreen(now);
  scheduler.tick(now, {
    idleSec: powerMonitor.getSystemIdleTime(),
    blocked: blocker.value,
    inHours: inWorkHours(settings.hours, new Date(now)),
  });
  const snap = scheduler.snapshot();
  tray?.setToolTip(trayTip(snap));
  if (settingsWin?.isVisible()) send(settingsWin, 'tick', { snapshot: snap, statusText: statusText(snap), laterText: laterText(snap) });
}

function setupScheduler() {
  scheduler = new Scheduler(settings, Date.now());
  scheduler.on('active', (ms) => stats.add('activeMs', ms));
  scheduler.on('natural-rest', () => stats.add('natural'));
  scheduler.on('warning', openWarning);
  scheduler.on('warning-cancelled', closeWarning);
  scheduler.on('break-start', (info) => {
    currentBreak = { ...info, steps: planSteps(info.type, info.durationMs) };
    openBreakWindows();
  });
  scheduler.on('break-end', ({ type, reason }) => {
    stats.add(reason === 'completed' ? type : reason);
    breakWins.forEach((w) => send(w, 'break-ending', reason));
    closeBreakWindows(reason === 'completed' ? 900 : 200);
    saveStats();
  });
  scheduler.on('change', () => {
    refreshTray();
    send(settingsWin, 'state', fullState());
  });
}

function saveStats() {
  if (!stats.dirty) return;
  stats.dirty = false;
  save('stats.json', stats);
}

// ---------- lifecycle ----------

function start() {
  const stored = readJson(dataFile('settings.json'));
  settings = normalize(stored);
  stats = new Stats(readJson(dataFile('stats.json')));
  setupScheduler();
  setupIpc();
  applySettings(null);

  if (IS_MAC) {
    app.dock?.hide();
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  } else {
    Menu.setApplicationMenu(null);
  }
  try {
    tray = new Tray(trayImage(false));
    if (process.platform === 'win32') tray.on('click', openSettings);
  } catch (err) {
    console.error('Tray unavailable:', err.message);
  }
  refreshTray();

  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, onDisplaysChanged);
  }
  setInterval(tick, 1000);
  setInterval(saveStats, 60_000);

  const cmd = parseArgs(process.argv);
  if (cmd) runCommand(cmd);
  else if (!stored || !tray) openSettings();
  if (!stored) save('settings.json', settings);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (process.platform === 'win32') app.setAppUserModelId('mn.eyeowl.app');
  app.on('second-instance', (_, argv) => { if (scheduler) runCommand(parseArgs(argv)); });
  app.on('activate', () => { if (scheduler) openSettings(); });
  app.on('window-all-closed', () => { /* keep running in the tray */ });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (stats) saveStats();
  });
  app.whenReady().then(start);
}
