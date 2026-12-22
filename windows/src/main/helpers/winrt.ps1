# BOO's bridge to two Windows Runtime APIs, so the app needs no native modules:
#  - Now playing: the system media sessions behind the Windows volume flyout (Spotify, Apple Music,
#    browsers and others), with play/pause, next, previous and seek. It only reads sessions that already
#    exist, so it never launches a music app.
#  - Focus: Windows 11's FocusSessionManager, which turns on Do Not Disturb. Microsoft gates it as a
#    Limited Access Feature, so it works only when the build carries an unlock token (BOO_FOCUS_LAF_*).
# Protocol: one JSON object per line on stdout; one command per line on stdin
# (playpause | next | prev | seek <seconds> | sources <music|all> | focus-start <minutes> | focus-stop).
# By default only music apps are shown and controlled (Spotify, Apple Music, Media Player), as the Mac build shows
# Spotify and Apple Music; "sources all" adds browsers and every other player.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(5000); $task.Result }
function Emit($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
$MgrT = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$PropsT = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = Await ($MgrT::RequestAsync()) $MgrT

# ---- focus: supported only if this build can unlock the feature ----
$focus = $null; $focusOK = $false
try {
  [Windows.UI.Shell.FocusSessionManager, Windows.UI.Shell, ContentType = WindowsRuntime] | Out-Null
  [Windows.ApplicationModel.LimitedAccessFeatures, Windows.ApplicationModel, ContentType = WindowsRuntime] | Out-Null
  if ([Windows.UI.Shell.FocusSessionManager]::IsSupported) {
    $tok = [Environment]::GetEnvironmentVariable('BOO_FOCUS_LAF_TOKEN'); $att = [Environment]::GetEnvironmentVariable('BOO_FOCUS_LAF_ATTESTATION')
    if ($tok -and $att) {
      $r = [Windows.ApplicationModel.LimitedAccessFeatures]::TryUnlockFeature('com.microsoft.windows.focussessionmanager.1', $tok, $att)
      $focusOK = ("$($r.Status)" -eq 'Available' -or "$($r.Status)" -eq 'AvailableWithoutToken')
    }
    $focus = [Windows.UI.Shell.FocusSessionManager]::GetDefault()
  }
} catch { $focusOK = $false }
$script:lastFocus = $(if ($focus) { $focus.IsFocusActive } else { $false })
Emit @{ type = 'focus'; supported = $focusOK; active = $script:lastFocus }

function SourceName([string]$aumid) {
  if ($aumid -match 'Spotify') { return 'Spotify' }
  if ($aumid -match 'AppleMusic|AppleInc') { return 'Apple Music' }
  if ($aumid -match 'msedge') { return 'Edge' }
  if ($aumid -match 'chrome') { return 'Chrome' }
  if ($aumid -match 'firefox') { return 'Firefox' }
  if ($aumid -match 'ZuneMusic|Media\.Player') { return 'Media Player' }
  return ($aumid -split '[!\\]')[-1] -replace '\.exe$', ''
}

$script:allSources = ([Environment]::GetEnvironmentVariable('BOO_MUSIC_SOURCES') -eq 'all')
# Development only: "match:<pattern>" pins BOO to one player, so tests and demos never touch anything else playing.
$script:only = [Environment]::GetEnvironmentVariable('BOO_MUSIC_ONLY')
function Allowed($s) {
  if ($script:only) { return $s.SourceAppUserModelId -match $script:only }
  $script:allSources -or ($s.SourceAppUserModelId -match 'Spotify|AppleMusic|AppleInc|ZuneMusic')
}

# The session BOO shows is the one its buttons control: a playing one first, else the most recent allowed one.
function PickSession() {
  $sessions = @($mgr.GetSessions() | Where-Object { Allowed $_ })
  $cur = $mgr.GetCurrentSession()
  if ($cur -and (Allowed $cur) -and "$($cur.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing') { return $cur }
  foreach ($s in $sessions) { if ("$($s.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing') { return $s } }
  if ($cur -and (Allowed $cur)) { return $cur }
  if ($sessions.Count) { return $sessions[0] }
  return $null
}

# The artwork stream reaches PowerShell as a bare COM object whose WinRT methods it cannot bind, so the
# interface members are called through .NET reflection instead.
$asTaskP = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperationWithProgress`2' })[0]
function ReadArt($thumb) {
  if (-not $thumb) { return $null }
  try {
    $stream = Await ($thumb.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $size = [uint32][Windows.Storage.Streams.IRandomAccessStream].GetProperty('Size').GetValue($stream)
    if ($size -eq 0 -or $size -gt 4MB) { return $null }
    $buf = [Windows.Storage.Streams.Buffer]::new($size)
    $op = [Windows.Storage.Streams.IInputStream].GetMethod('ReadAsync').Invoke($stream, @($buf, $size, [Windows.Storage.Streams.InputStreamOptions]::None))
    $task = $asTaskP.MakeGenericMethod([Windows.Storage.Streams.IBuffer], [uint32]).Invoke($null, @($op)); [void]$task.Wait(5000)
    $bytes = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::ToArray($task.Result)
    $type = if ($bytes[0] -eq 0xFF) { 'image/jpeg' } else { 'image/png' }
    return "data:$type;base64," + [Convert]::ToBase64String($bytes)
  } catch { return $null }
}

# Commands arrive on stdin. Console.In blocks in Windows PowerShell 5.1 (its ReadLineAsync is not
# asynchronous), so a second runspace reads the lines into a queue. The main loop sleeps on that queue, so a
# click is carried out the moment it arrives, and the players are asked less often while nothing plays.
$queue = [System.Collections.Concurrent.BlockingCollection[string]]::new()
$rs = [runspacefactory]::CreateRunspace(); $rs.Open(); $rs.SessionStateProxy.SetVariable('queue', $queue)
$reader = [powershell]::Create(); $reader.Runspace = $rs
[void]$reader.AddScript({ while ($true) { $l = [Console]::In.ReadLine(); if ($null -eq $l) { $queue.Add('__eof'); break }; $queue.Add($l) } })
[void]$reader.BeginInvoke()

$lastKey = ''; $lastSent = ''; $session = $null; $line = $null; $wait = 0; $soon = 0
while ($true) {
  # commands
  while ($queue.TryTake([ref]$line, [int]$wait)) {
    $wait = 0 # drain the rest without waiting
    if ($line -eq '__eof') { exit 0 } # BOO closed the pipe: quit with it
    $parts = $line.Trim() -split ' ', 2
    try {
      switch ($parts[0]) {
        # Explicit play or pause, as the Windows flyout does: some players (Chromium-based ones) offer no toggle.
        'playpause' { if ($session) {
          if ("$($session.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing') { [void](Await ($session.TryPauseAsync()) ([bool])) }
          else { [void](Await ($session.TryPlayAsync()) ([bool])) } } }
        'next' { if ($session) { [void](Await ($session.TrySkipNextAsync()) ([bool])) } }
        'prev' { if ($session) { [void](Await ($session.TrySkipPreviousAsync()) ([bool])) } }
        'seek' { if ($session) { [void](Await ($session.TryChangePlaybackPositionAsync([long]([double]$parts[1] * 10000000))) ([bool])) } }
        'sources' { $script:allSources = ($parts[1] -eq 'all'); $session = PickSession }
        'focus-start' { if ($focusOK) { [void]$focus.TryStartFocusSession([DateTimeOffset]::Now.AddMinutes([double]$parts[1])) } }
        'focus-stop' { if ($focusOK) { $focus.DeactivateFocus() } }
      }
    } catch { Emit @{ type = 'error'; message = "$($parts[0]): $($_.Exception.Message.Split("`n")[0])" } }
    $lastSent = '' # report the new state at once
    $soon = 4 # the player applies a command a beat later: look again shortly
  }

  # now playing
  try {
    $session = PickSession
    if (-not $session) {
      $msg = @{ type = 'media'; active = $false }
    } else {
      $props = Await ($session.TryGetMediaPropertiesAsync()) $PropsT
      $tl = $session.GetTimelineProperties()
      $status = "$($session.GetPlaybackInfo().PlaybackStatus)"
      $key = "$($session.SourceAppUserModelId)|$($props.Title)|$($props.Artist)"
      $msg = @{
        type = 'media'; active = [bool]$props.Title; key = $key; source = (SourceName $session.SourceAppUserModelId)
        title = $props.Title; artist = $props.Artist; album = $props.AlbumTitle
        duration = $tl.EndTime.TotalSeconds; position = $tl.Position.TotalSeconds
        positionAt = $tl.LastUpdatedTime.ToUnixTimeMilliseconds(); playing = ($status -eq 'Playing')
      }
      if ($key -ne $lastKey -and $props.Title) {
        $lastKey = $key
        $art = ReadArt $props.Thumbnail
        Emit @{ type = 'art'; key = $key; data = $art }
      }
    }
    $json = $msg | ConvertTo-Json -Compress
    if ($json -ne $lastSent) { [Console]::Out.WriteLine($json); [Console]::Out.Flush(); $lastSent = $json }
  } catch { }
  if ($focus) {
    $fa = $focus.IsFocusActive
    if ($fa -ne $script:lastFocus) { $script:lastFocus = $fa; Emit @{ type = 'focus'; supported = $focusOK; active = $fa } }
  }
  if ($soon -gt 0) { $soon--; $wait = 250 } elseif ($session -and $status -eq 'Playing') { $wait = 700 } else { $wait = 1500 }
}
