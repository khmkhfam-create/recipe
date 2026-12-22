# ホーム画面のアイコン(PNG)を作る。Windows の PowerShell で動く。
#   npm run icons
# れんが色の背景に、クリーム色のおわんと湯気。
# まわりを丸く切られても 絵が切れないように、まん中に寄せている。

Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'public\icons'
New-Item -ItemType Directory -Force $outDir | Out-Null

$brick = [System.Drawing.ColorTranslator]::FromHtml('#B9583A')
$cream = [System.Drawing.ColorTranslator]::FromHtml('#FBF3E6')

function New-Pt([double]$x, [double]$y) { New-Object System.Drawing.PointF ([single]$x), ([single]$y) }

function Draw-Icon([int]$size, [string]$path, [double]$scale) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.PixelOffsetMode = 'HighQuality'
  $g.FillRectangle((New-Object System.Drawing.SolidBrush $brick), 0, 0, $size, $size)

  # 絵は 64 x 64 のマスで考えて、大きさ s で広げる(まん中に置く)
  $s = $size * $scale / 64
  $ox = $size / 2 - 32 * $s
  $oy = $size / 2 - 32 * $s
  $creamBrush = New-Object System.Drawing.SolidBrush $cream

  # 湯気(3本の波線)
  $steam = New-Object System.Drawing.Pen $cream, ([single](3.2 * $s))
  $steam.StartCap = 'Round'; $steam.EndCap = 'Round'
  foreach ($x in 22, 32, 42) {
    $g.DrawBezier($steam,
      (New-Pt ($ox + $x * $s) ($oy + 8 * $s)),
      (New-Pt ($ox + ($x - 5) * $s) ($oy + 12 * $s)),
      (New-Pt ($ox + ($x + 5) * $s) ($oy + 16 * $s)),
      (New-Pt ($ox + $x * $s) ($oy + 21 * $s)))
  }

  # おわん(上がまっすぐ、下が丸い)
  $bowl = New-Object System.Drawing.Drawing2D.GraphicsPath
  $bowl.AddArc([single]($ox + 9 * $s), [single]($oy + 6 * $s), [single](46 * $s), [single](46 * $s), 0, 180)
  $bowl.CloseFigure()
  $g.FillPath($creamBrush, $bowl)
  # ふち
  $g.FillRectangle($creamBrush, [single]($ox + 7 * $s), [single]($oy + 27 * $s), [single](50 * $s), [single](4 * $s))
  # 台
  $g.FillRectangle($creamBrush, [single]($ox + 24 * $s), [single]($oy + 51 * $s), [single](16 * $s), [single](4 * $s))

  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Output "作りました: $path"
}

Draw-Icon 512 (Join-Path $outDir 'icon-512.png') 0.78
Draw-Icon 192 (Join-Path $outDir 'icon-192.png') 0.78
Draw-Icon 512 (Join-Path $outDir 'icon-maskable-512.png') 0.6
Draw-Icon 180 (Join-Path $outDir 'apple-touch-icon.png') 0.78
