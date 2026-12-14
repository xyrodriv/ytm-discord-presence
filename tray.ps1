# YouTube Music for Discord - tray wrapper.
# Starts the Node app with no window and keeps an icon in the notification
# area: Start, Stop, Open YouTube Music, Open log, Quit.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# One tray at a time. A second launch would only add an icon and a second app
# that cannot use the port.
$created = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\YtmDiscordPresenceTray", [ref]$created)
if (-not $created) { exit }

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$iconPath = Join-Path $root "app.ico"
$logPath = Join-Path $root "presence.log"
$script:proc = $null
$script:startedAt = $null
$script:warned = $false
$node = Get-Command node -ErrorAction SilentlyContinue

function Start-App {
  if ($script:proc -and -not $script:proc.HasExited) { return }
  if (-not $node) {
    [System.Windows.Forms.MessageBox]::Show("Node.js is not installed. Install Node.js 20 or newer, then start this again.", "YouTube Music for Discord")
    return
  }
  $script:proc = Start-Process -FilePath $node.Source -ArgumentList "src/index.mjs" `
    -WorkingDirectory $root -WindowStyle Hidden -PassThru
  $script:startedAt = Get-Date
  $script:warned = $false
}

function Stop-App {
  if ($script:proc -and -not $script:proc.HasExited) {
    try { Stop-Process -Id $script:proc.Id -Force } catch {}
  }
  $script:proc = $null
}

$notify = New-Object System.Windows.Forms.NotifyIcon
if (Test-Path $iconPath) { $notify.Icon = New-Object System.Drawing.Icon($iconPath) }
$notify.Text = "YouTube Music for Discord"
$notify.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$status = New-Object System.Windows.Forms.ToolStripMenuItem("Starting...")
$status.Enabled = $false
[void]$menu.Items.Add($status)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$startItem = New-Object System.Windows.Forms.ToolStripMenuItem("Start")
$stopItem = New-Object System.Windows.Forms.ToolStripMenuItem("Stop")
[void]$menu.Items.Add($startItem)
[void]$menu.Items.Add($stopItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$openMusic = New-Object System.Windows.Forms.ToolStripMenuItem("Open YouTube Music")
$openLog = New-Object System.Windows.Forms.ToolStripMenuItem("Open log")
[void]$menu.Items.Add($openMusic)
[void]$menu.Items.Add($openLog)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$quitItem = New-Object System.Windows.Forms.ToolStripMenuItem("Quit")
[void]$menu.Items.Add($quitItem)
$notify.ContextMenuStrip = $menu

$startItem.Add_Click({ Start-App })
$stopItem.Add_Click({ Stop-App })
$openMusic.Add_Click({ Start-Process "https://music.youtube.com" })
$openLog.Add_Click({
  if (Test-Path $logPath) { Start-Process -FilePath $logPath }
  else { [System.Windows.Forms.MessageBox]::Show("No log yet. Start the app first.", "YouTube Music for Discord") }
})

$context = New-Object System.Windows.Forms.ApplicationContext

$quitItem.Add_Click({
  Stop-App
  $notify.Visible = $false
  $notify.Dispose()
  $context.ExitThread()
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick({
  $running = $script:proc -and -not $script:proc.HasExited
  if (-not $running -and $script:proc -and $script:startedAt -and -not $script:warned -and
      ((Get-Date) - $script:startedAt).TotalSeconds -lt 6) {
    # The app died right after launch (no config, port busy). Say so, because
    # its own window is hidden.
    $script:warned = $true
    $notify.ShowBalloonTip(8000, "YouTube Music for Discord",
      "The app stopped. Use Open log in this menu to see why.",
      [System.Windows.Forms.ToolTipIcon]::Warning)
  }
  $status.Text = if ($running) { "Running" } else { "Stopped" }
  $startItem.Enabled = -not $running
  $stopItem.Enabled = $running
  $notify.Text = if ($running) { "YouTube Music for Discord - running" } else { "YouTube Music for Discord - stopped" }
})
$timer.Start()

Start-App
[System.Windows.Forms.Application]::Run($context)
$timer.Dispose()
