# Drives src/main/helpers/screen.ps1 with real windows: this process is "another app", a second one owns the pill.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace T -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr w);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr w, uint cmd);
[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
'@
function Pump([int]$ms) { $end = [DateTime]::Now.AddMilliseconds($ms); while ([DateTime]::Now -lt $end) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 20 } }
# Windows lets only the process with the latest input take the front: an unassigned key counts, and opens no menu.
function Front($form) { [T.Win]::keybd_event(0xFF, 0, 0, [UIntPtr]::Zero); [T.Win]::keybd_event(0xFF, 0, 2, [UIntPtr]::Zero); [void][T.Win]::SetForegroundWindow($form.Handle); Pump 1200 }
function Start-PS([string]$arguments) {
  $i = New-Object Diagnostics.ProcessStartInfo 'powershell.exe', "-NoProfile -NonInteractive -ExecutionPolicy Bypass $arguments"
  $i.UseShellExecute = $false; $i.RedirectStandardOutput = $true; $i.CreateNoWindow = $true
  [Diagnostics.Process]::Start($i)
}
$pillScript = Join-Path $env:TEMP "boo-pill-$PID.ps1"
Set-Content $pillScript @'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object Windows.Forms.Form -Property @{ FormBorderStyle = 'None'; StartPosition = 'Manual'; Location = '300,0'; Size = '240,32'; TopMost = $true; ShowInTaskbar = $false }
$f.Add_Shown({ [Console]::Out.WriteLine($f.Handle.ToInt64()); [Console]::Out.Flush() })
[Windows.Forms.Application]::Run($f)
'@
$pill = Start-PS "-File `"$pillScript`""
$handle = [long]$pill.StandardOutput.ReadLine()
function Covered { while ($script:line.IsCompleted -and $script:line.Result) { $script:state = ($script:line.Result -eq 'true'); $script:line = $helper.StandardOutput.ReadLineAsync(); Pump 50 }; $script:state }
function PillAbove($form) { $w = $form.Handle; while (($w = [T.Win]::GetWindow($w, 3)) -ne [IntPtr]::Zero) { if ($w.ToInt64() -eq $handle) { return $true } }; $false }
try {
  $r = [ordered]@{}
  $app = New-Object Windows.Forms.Form -Property @{ StartPosition = 'Manual'; Location = '200,0'; Size = '500,400'; TopMost = $true }
  $app.Show(); $app.BringToFront(); Front $app
  if ([T.Win]::GetForegroundWindow() -ne $app.Handle) { throw 'the test window could not come to the front' }
  # The helper starts only now: it raises the pill once per app that comes to the front, so the window must be settled by then.
  $helper = Start-PS "-File `"$PSScriptRoot\..\src\main\helpers\screen.ps1`" -Pill $handle"
  $script:state = $false; $script:line = $helper.StandardOutput.ReadLineAsync()
  $r.topBefore = PillAbove $app
  $end = [DateTime]::Now.AddSeconds(20) # it compiles its C# first
  while (-not (PillAbove $app) -and [DateTime]::Now -lt $end) { Pump 200 }
  $r.normal = Covered; $r.topAfterTopmost = PillAbove $app
  $app.TopMost = $false; $app.WindowState = 'Maximized'; Pump 1200; $r.maximized = Covered
  $app.WindowState = 'Normal'; $app.FormBorderStyle = 'None'; $app.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds; Front $app; $r.fullScreen = Covered
  $app.WindowState = 'Minimized'; Pump 1200; $r.minimized = Covered
  $pill.Kill(); $r.helperEnded = $helper.WaitForExit(5000)
  $r | ConvertTo-Json -Compress
} finally {
  foreach ($p in $pill, $helper) { if ($p -and -not $p.HasExited) { $p.Kill() } }
  Remove-Item $pillScript -ErrorAction SilentlyContinue
}
