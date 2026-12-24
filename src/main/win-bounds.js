const { spawn } = require('child_process');
const readline = require('readline');
const { screen } = require('electron');

const PS_SCRIPT = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
public static class WinBounds {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
  public static string Query(long targetHwnd) {
    IntPtr h = targetHwnd == 0 ? GetForegroundWindow() : new IntPtr(targetHwnd);
    if (h == IntPtr.Zero || !IsWindow(h) || !IsWindowVisible(h) || IsIconic(h)) return "null";
    uint pid = 0;
    GetWindowThreadProcessId(h, out pid);
    RECT r;
    if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) {
      if (!GetWindowRect(h, out r)) return "null";
    }
    return "{\\"hwnd\\":" + h.ToInt64() + ",\\"pid\\":" + pid + ",\\"left\\":" + r.Left + ",\\"top\\":" + r.Top + ",\\"right\\":" + r.Right + ",\\"bottom\\":" + r.Bottom + "}";
  }
}
"@
while ($line = [Console]::In.ReadLine()) {
  $h = 0L
  [void][long]::TryParse($line.Trim(), [ref]$h)
  try {
    [Console]::Out.WriteLine([WinBounds]::Query($h))
  } catch {
    [Console]::Out.WriteLine("null")
  }
}
`;

/**
 * Reads ONLY foreground/target window position, size, and handle (never titles or contents).
 */
function createWinBoundsHelper({ logger }) {
  let proc = null;
  let rl = null;
  const queue = [];

  function ensureStarted() {
    if (proc && !proc.killed) return;
    const encoded = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');
    proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      const resolve = queue.shift();
      if (!resolve) return;
      try {
        const raw = JSON.parse(line.trim());
        if (!raw) return resolve(null);
        const physRect = {
          x: raw.left,
          y: raw.top,
          width: Math.max(0, raw.right - raw.left),
          height: Math.max(0, raw.bottom - raw.top)
        };
        const dip = screen.screenToDipRect(null, physRect);
        resolve({
          hwnd: raw.hwnd,
          pid: raw.pid,
          x: dip.x,
          y: dip.y,
          width: dip.width,
          height: dip.height
        });
      } catch {
        resolve(null);
      }
    });
    proc.on('exit', () => {
      while (queue.length) queue.shift()(null);
      proc = null;
      rl = null;
    });
    proc.on('error', (err) => {
      if (logger) logger.warn('WinBounds helper error', { error: err.message });
    });
  }

  function query(hwnd = 0) {
    ensureStarted();
    return new Promise((resolve) => {
      if (!proc || proc.killed || !proc.stdin.writable) {
        resolve(null);
        return;
      }
      queue.push(resolve);
      proc.stdin.write(`${hwnd}\n`);
    });
  }

  function stop() {
    if (proc && !proc.killed) {
      proc.kill();
      proc = null;
    }
  }

  return { query, stop };
}

module.exports = { createWinBoundsHelper };
