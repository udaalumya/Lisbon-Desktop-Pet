param(
  [Parameter(Mandatory=$true)][string]$Action,
  [string]$Arg = ""
)

$ErrorActionPreference = "Stop"

if ($Action -in @("vol_get","vol_set","vol_delta","vol_mute","vol_unmute")) {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int NotImpl1(); int NotImpl2();
  int GetChannelCount(out int pnChannelCount);
  int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
  int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
  int GetMasterVolumeLevel(out float pfLevelDB);
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
  int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
  int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
  int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
  int GetMute(out bool pbMute);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
}

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int NotImpl1();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}

public static class SysAudio {
  static IAudioEndpointVolume GetEp() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice dev;
    enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
    var iid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
    object ep;
    dev.Activate(ref iid, 1, IntPtr.Zero, out ep);
    return (IAudioEndpointVolume)ep;
  }
  public static int GetVol() {
    float v; GetEp().GetMasterVolumeLevelScalar(out v);
    return (int)Math.Round(v * 100);
  }
  public static int SetVol(int pct) {
    pct = Math.Max(0, Math.Min(100, pct));
    var g = Guid.Empty;
    GetEp().SetMasterVolumeLevelScalar(pct / 100.0f, ref g);
    return GetVol();
  }
  public static void SetMute(bool m) {
    var g = Guid.Empty;
    GetEp().SetMute(m, ref g);
  }
}
"@
  if ($Action -eq "vol_get") { Write-Output ([SysAudio]::GetVol()) }
  elseif ($Action -eq "vol_set") { Write-Output ([SysAudio]::SetVol([int]$Arg)) }
  elseif ($Action -eq "vol_delta") {
    $cur = [SysAudio]::GetVol()
    Write-Output ([SysAudio]::SetVol($cur + [int]$Arg))
  }
  elseif ($Action -eq "vol_mute") { [SysAudio]::SetMute($true); Write-Output "muted" }
  elseif ($Action -eq "vol_unmute") { [SysAudio]::SetMute($false); Write-Output "unmuted" }
  exit 0
}

if ($Action -in @("bright_get","bright_set","bright_delta")) {
  Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class DdcBrightness {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
  public struct PHYSICAL_MONITOR {
    public IntPtr hPhysicalMonitor;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
    public string szPhysicalMonitorDescription;
  }
  public delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, IntPtr lprcRect, IntPtr dwData);
  [DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprcClip, MonitorEnumProc lpfnEnum, IntPtr dwData);
  [DllImport("dxva2.dll")] public static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, ref uint count);
  [DllImport("dxva2.dll")] public static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr hMonitor, uint size, [Out] PHYSICAL_MONITOR[] arr);
  [DllImport("dxva2.dll")] public static extern bool GetMonitorBrightness(IntPtr hMon, ref uint min, ref uint cur, ref uint max);
  [DllImport("dxva2.dll")] public static extern bool SetMonitorBrightness(IntPtr hMon, uint val);
  [DllImport("dxva2.dll")] public static extern bool DestroyPhysicalMonitors(uint size, [In] PHYSICAL_MONITOR[] arr);

  public static string Run(string op, int val) {
    var list = new List<PHYSICAL_MONITOR>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr hm, IntPtr hdc, IntPtr r, IntPtr d) => {
      uint c = 0;
      if (GetNumberOfPhysicalMonitorsFromHMONITOR(hm, ref c) && c > 0) {
        var arr = new PHYSICAL_MONITOR[c];
        if (GetPhysicalMonitorsFromHMONITOR(hm, c, arr)) list.AddRange(arr);
      }
      return true;
    }, IntPtr.Zero);
    if (list.Count == 0) return "UNSUPPORTED";
    int updated = 0;
    int lastVal = -1;
    foreach (var pm in list) {
      uint mn = 0, cur = 0, mx = 0;
      if (GetMonitorBrightness(pm.hPhysicalMonitor, ref mn, ref cur, ref mx) && mx > mn) {
        if (op == "get") {
          lastVal = (int)Math.Round((cur - mn) * 100.0 / (mx - mn));
          updated++;
        } else {
          int curPct = (int)Math.Round((cur - mn) * 100.0 / (mx - mn));
          int targetPct = op == "delta" ? curPct + val : val;
          targetPct = Math.Max(0, Math.Min(100, targetPct));
          uint rawTarget = (uint)Math.Round(mn + (mx - mn) * (targetPct / 100.0));
          if (SetMonitorBrightness(pm.hPhysicalMonitor, rawTarget)) {
            lastVal = targetPct;
            updated++;
          }
        }
      }
    }
    DestroyPhysicalMonitors((uint)list.Count, list.ToArray());
    if (updated == 0) return "UNSUPPORTED";
    return lastVal.ToString();
  }
}
"@
  if ($Action -eq "bright_get") { Write-Output ([DdcBrightness]::Run("get", 0)) }
  elseif ($Action -eq "bright_set") { Write-Output ([DdcBrightness]::Run("set", [int]$Arg)) }
  elseif ($Action -eq "bright_delta") { Write-Output ([DdcBrightness]::Run("delta", [int]$Arg)) }
  exit 0
}

if ($Action -eq "list_windowed") {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  $procs = Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowTitle } | Select-Object Id, ProcessName, MainWindowTitle
  if (-not $procs) { Write-Output "[]"; exit 0 }
  Write-Output ($procs | ConvertTo-Json -Compress)
  exit 0
}

if ($Action -eq "close_app") {
  $pidNum = 0
  if ([int]::TryParse($Arg, [ref]$pidNum) -and $pidNum -gt 0) {
    $p = Get-Process -Id $pidNum -ErrorAction SilentlyContinue
    if (-not $p) { Write-Output "NOT_RUNNING"; exit 0 }
    if ($p.MainWindowHandle -ne [IntPtr]::Zero -and $p.CloseMainWindow()) {
      Write-Output "CLOSED:1"
    } else {
      Write-Output "NO_WINDOW"
    }
    exit 0
  }
  $procs = Get-Process -Name $Arg -ErrorAction SilentlyContinue
  if (-not $procs) { Write-Output "NOT_RUNNING"; exit 0 }
  $sent = 0
  foreach ($p in $procs) {
    if ($p.MainWindowHandle -ne [IntPtr]::Zero) {
      if ($p.CloseMainWindow()) { $sent++ }
    }
  }
  if ($sent -gt 0) { Write-Output "CLOSED:$sent" }
  else { Write-Output "NO_WINDOW" }
  exit 0
}
