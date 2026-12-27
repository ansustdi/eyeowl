'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

function setAutostart(enabled) {
  // In development this would register the bare Electron binary.
  if (!app.isPackaged) return;
  if (process.platform !== 'linux') {
    // The portable build runs from a temp folder; point at the real file.
    const portable = process.env.PORTABLE_EXECUTABLE_FILE;
    app.setLoginItemSettings({ openAtLogin: enabled, ...(portable && { path: portable }) });
    return;
  }
  const config = process.env.XDG_CONFIG_HOME || path.join(app.getPath('home'), '.config');
  const file = path.join(config, 'autostart', 'eyeowl.desktop');
  if (!enabled) {
    fs.rmSync(file, { force: true });
    return;
  }
  const exe = process.env.APPIMAGE || process.execPath;
  const quoted = `"${exe.replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%')}"`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `[Desktop Entry]\nType=Application\nName=EyeOwl\nExec=${quoted}\nTerminal=false\n`);
}

module.exports = { setAutostart };
