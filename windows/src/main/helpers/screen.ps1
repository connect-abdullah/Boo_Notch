# BOO's watch over the screen, so the app needs no native modules:
#  - Full screen: tells BOO when another app fills the pill's display (a film, a game, F11 in a browser).
#  - On top: puts the pill back above everything else whenever another app comes to the front.
# Run: screen.ps1 -Pill <window handle>. Prints "true" or "false" when the answer changes, and ends with BOO's window.
param([Parameter(Mandatory)][long]$Pill)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class BooScreen {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int Size; public RECT Monitor, Work; public uint Flags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr w);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr w, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO info);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr w, int index);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder name, int max);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr w, int attribute, out int value, int size);

  // Windows' own full-size windows: the desktop, the taskbar, Start, Search and the task switcher.
  static readonly HashSet<string> Shell = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
    "Windows.UI.Core.CoreWindow", "XamlExplorerHostIslandWindow", "MultitaskingViewFrame", "ForegroundStaging" };

  static bool Fills(IntPtr w, IntPtr monitor) {
    if (!IsWindowVisible(w) || IsIconic(w)) return false;
    int cloaked; // on another virtual desktop, or a suspended Store app
    if (DwmGetWindowAttribute(w, 14, out cloaked, 4) == 0 && cloaked != 0) return false;
    RECT r; MONITORINFO m = new MONITORINFO(); m.Size = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetWindowRect(w, out r) || !GetMonitorInfo(monitor, ref m)) return false;
    if (r.Left > m.Monitor.Left || r.Top > m.Monitor.Top || r.Right < m.Monitor.Right || r.Bottom < m.Monitor.Bottom) return false;
    // With a taskbar that hides itself, a maximized window also covers the screen, but its frame hangs over the edges.
    if (IsZoomed(w) && r.Left < m.Monitor.Left) return false;
    StringBuilder name = new StringBuilder(256);
    GetClassName(w, name, name.Capacity);
    return !Shell.Contains(name.ToString());
  }

  public static void Watch(IntPtr pill) {
    SetThreadDpiAwarenessContext(new IntPtr(-4)); // real pixels on every display
    uint boo; GetWindowThreadProcessId(pill, out boo);
    // Each display's most recent app in front: a film keeps its display while you work on another one.
    Dictionary<IntPtr, IntPtr> front = new Dictionary<IntPtr, IntPtr>();
    IntPtr last = IntPtr.Zero; bool filled = false;
    while (IsWindow(pill)) {
      IntPtr w = GetForegroundWindow(); uint pid; GetWindowThreadProcessId(w, out pid);
      bool other = w != IntPtr.Zero && pid != boo;
      if (other) front[MonitorFromWindow(w, 2)] = w;

      IntPtr monitor = MonitorFromWindow(pill, 2), top;
      bool now = front.TryGetValue(monitor, out top) && Fills(top, monitor);
      if (now != filled) { filled = now; Console.Out.WriteLine(now ? "true" : "false"); Console.Out.Flush(); }

      // HWND_TOPMOST again, without moving, resizing or taking focus.
      if (!filled && ((other && w != last) || (GetWindowLong(pill, -20) & 8) == 0)) SetWindowPos(pill, new IntPtr(-1), 0, 0, 0, 0, 0x4013);
      if (other) last = w;
      Thread.Sleep(250);
    }
  }
}
'@
[BooScreen]::Watch([IntPtr]$Pill)
