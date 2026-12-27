'use strict';
const { execFile } = require('node:child_process');

const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: 8000, windowsHide: true }, (err, stdout) => resolve(err ? '' : stdout));
});

// The shell's own notification state misses ordinary full-screen windows, so
// also compare the foreground window with its monitor. A maximized window can
// cover the monitor too (auto-hidden taskbar) but keeps its caption style.
const WIN_SCRIPT = `
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class EyeOwl {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct INFO { public int Size; public RECT Monitor, Work; public int Flags; }
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr w, int flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref INFO i);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w, int index);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  public static bool Busy() {
    int state;
    // 3 = exclusive Direct3D, 4 = presentation mode
    if (SHQueryUserNotificationState(out state) == 0 && (state == 3 || state == 4)) return true;
    IntPtr w = GetForegroundWindow();
    if (w == IntPtr.Zero) return false;
    StringBuilder name = new StringBuilder(64);
    GetClassName(w, name, 64);
    string c = name.ToString();
    if (c == "Progman" || c == "WorkerW" || c == "Windows.UI.Core.CoreWindow" || c == "XamlExplorerHostIslandWindow") return false;
    if (IsZoomed(w) && (GetWindowLong(w, -16) & 0xC00000) == 0xC00000) return false;
    RECT r; INFO i = new INFO();
    i.Size = Marshal.SizeOf(typeof(INFO));
    if (!GetWindowRect(w, out r) || !GetMonitorInfo(MonitorFromWindow(w, 2), ref i)) return false;
    return r.L <= i.Monitor.L + 1 && r.T <= i.Monitor.T + 1 && r.R >= i.Monitor.R - 1 && r.B >= i.Monitor.B - 1;
  }
}
'@
[EyeOwl]::Busy()`;

const detectors = {
  async win32() {
    const encoded = Buffer.from(WIN_SCRIPT, 'utf16le').toString('base64');
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded]);
    return out.trim() === 'True';
  },
  // Video players, calls and presentations hold this assertion. Unlike window
  // inspection, reading it needs no Accessibility permission.
  async darwin() {
    const out = await run('/usr/bin/pmset', ['-g', 'assertions']);
    return /^\s*PreventUserIdleDisplaySleep\s+1\s*$/m.test(out);
  },
  // X11 only: Wayland deliberately hides other apps' windows.
  async linux() {
    const id = (await run('xprop', ['-root', '_NET_ACTIVE_WINDOW'])).match(/0x[0-9a-f]+/i)?.[0];
    if (!id || Number(id) === 0) return false;
    return (await run('xprop', ['-id', id, '_NET_WM_STATE'])).includes('_NET_WM_STATE_FULLSCREEN');
  },
};

/** True while the user is in a full-screen app, presentation or video. */
async function isFullscreenBusy() {
  const detect = detectors[process.platform];
  return detect ? detect() : false;
}

module.exports = { isFullscreenBusy };
