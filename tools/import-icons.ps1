# 从 Windows XP 高清图标包（marchmountain，1024x1024 PNG）导入本项目需要的图标。
# 用法： pwsh -File tools/import-icons.ps1 [-Source <图标目录>]
# 输出： public/icons/xp/<size>/<name>.png，size = 256 / 48 / 32 / 16
param(
  [string]$Source = "C:\Users\Administrator\WorkBuddy\2026-12-17-23-26-29\windows-xp-icons\extracted\Windows XP High Resolution Icon Pack\Windows XP Icons"
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'public\icons\xp'
$sizes = @(256, 48, 32, 16)
foreach ($s in $sizes) { New-Item -ItemType Directory -Force -Path (Join-Path $out $s) | Out-Null }

# 源文件名（不带 .png） -> 项目内名称
$map = [ordered]@{
  'My Computer'                        = 'my-computer'
  'My Documents'                       = 'my-documents'
  'My Network Places'                  = 'my-network-places'
  'Recycle Bin (empty)'                = 'recycle-empty'
  'Recycle Bin (full)'                 = 'recycle-full'
  'Internet Explorer 6'                = 'ie'
  'Notepad'                            = 'notepad'
  'Paint'                              = 'paint'
  'Calculator'                         = 'calculator'
  'Minesweeper'                        = 'minesweeper'
  'Solitaire'                          = 'solitaire'
  'Windows Media Player 10'            = 'wmp'
  'MP3 player'                         = 'mp3-player'
  'My Music'                           = 'my-music'
  'My Pictures'                        = 'my-pictures'
  'My Videos'                          = 'my-videos'
  'Folder Closed'                      = 'folder'
  'Folder Opened'                      = 'folder-open'
  'New Folder'                         = 'folder-new'
  'Local Disk'                         = 'drive-local'
  'CD-ROM'                             = 'drive-cd'
  'Floppy Disk'                        = 'drive-floppy'
  'Desktop'                            = 'desktop'
  'Control Panel'                      = 'control-panel'
  'Help and Support'                   = 'help'
  'Search'                             = 'search'
  'Run'                                = 'run'
  'Logout'                             = 'logout'
  'Power'                              = 'power'
  'Standby'                            = 'standby'
  'Restart'                            = 'restart'
  'Programs'                           = 'programs'
  'Start Menu Programs'                = 'start-programs'
  'System Properties'                  = 'system-properties'
  'Display Properties'                 = 'display-properties'
  'Task Manager'                       = 'task-manager'
  'Generic Audio'                      = 'audio-file'
  'Audio CD'                           = 'audio-cd'
  'Volume'                             = 'volume'
  'Network Connection'                 = 'network'
  'Information'                        = 'info'
  'Alert'                              = 'warning'
  'Critical'                           = 'error'
  'Question'                           = 'question'
  'Success'                            = 'success'
  'Delete'                             = 'delete'
  'Copy'                               = 'copy'
  'Paste'                              = 'paste'
  'Back'                               = 'back'
  'Forward'                            = 'forward'
  'Up'                                 = 'up'
  'Folder View'                        = 'views'
  'Properties'                         = 'properties'
  'Rename'                             = 'rename'
  'Explorer Delete'                    = 'delete-file'
  'Sort Alphabetically'                = 'sort'
  'Windows Picture and Fax Viewer'     = 'picture-viewer'
  'Wordpad'                            = 'wordpad'
  'Command Prompt'                     = 'cmd'
  'Windows Update'                     = 'windows-update'
  'Security Center'                    = 'security-center'
  'Windows Messenger'                  = 'messenger'
  'Recent Documents'                   = 'recent'
  'Printers and Faxes'                 = 'printers'
  'User Accounts'                      = 'user-accounts'
  'Date and Time'                      = 'date-time'
  'Add or Remove Programs'             = 'add-remove'
  'Audio Devices'                      = 'audio-devices'
  'Mouse'                              = 'mouse'
  'Keyboard'                           = 'keyboard'
  'Fonts'                              = 'fonts'
  'Favorites'                          = 'favorites'
  'Email'                              = 'email'
  'Outlook Express'                    = 'outlook'
  'Windows Movie Maker'                = 'movie-maker'
  'Pinball'                            = 'pinball'
  'Freecell'                           = 'freecell'
  'Hearts'                             = 'hearts'
  'Spider Solitaire'                   = 'spider'
  'Windows Journal'                    = 'journal'
  'Generic Document'                   = 'document'
  'Generic Text Document'              = 'text-file'
  'TXT'                                = 'txt'
  'MP3'                                = 'mp3'
  'ZIP Drive'                          = 'drive-zip'
  'Tape Drive'                         = 'drive-tape'
  'Shortcut overlay'                   = 'shortcut'
}

$missing = @()
$count = 0
foreach ($src in $map.Keys) {
  $file = Join-Path $Source ($src + '.png')
  if (-not (Test-Path -LiteralPath $file)) { $missing += $src; continue }
  $img = [System.Drawing.Image]::FromFile($file)
  try {
    foreach ($s in $sizes) {
      $bmp = New-Object System.Drawing.Bitmap $s, $s
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $g.Clear([System.Drawing.Color]::Transparent)
      $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $s, $s))
      $g.Dispose()
      $bmp.Save((Join-Path $out "$s\$($map[$src]).png"), [System.Drawing.Imaging.ImageFormat]::Png)
      $bmp.Dispose()
    }
    $count++
  } finally { $img.Dispose() }
}

"导入 $count 个图标，尺寸 $($sizes -join '/')，输出 $out"
if ($missing.Count) { "缺失源图标：`n  " + ($missing -join "`n  ") }
