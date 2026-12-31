# Makes the setup program's pictures (scripts/installer/assets/*.bmp) from scripts/installer/assets/banner-source.png (the panel on
# the welcome and finish pages) and src/ui/assets/logo.png (the small logo at the top right of the other pages).
# Run from the repository root: powershell -NoProfile -Command "& ([scriptblock]::Create((Get-Content -Raw scripts/make-installer-images.ps1)))"
# Inno Setup picks the size closest to the screen scaling.
Add-Type -AssemblyName System.Drawing
$root = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { (Get-Location).Path }
$assets = Join-Path $root 'scripts\installer\assets'

function Save-Bmp($image, $path) {
  $image.Save($path, [System.Drawing.Imaging.ImageFormat]::Bmp)
  $image.Dispose()
}
function New-Canvas($w, $h) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::White)
  return @($bmp, $g)
}

# The tall panel: the picture is scaled to cover the size and the overflow is cut from the middle. A 3 pixel
# margin of the source is dropped first, because it carries a thin frame line.
$source = [System.Drawing.Image]::FromFile((Join-Path $assets 'banner-source.png'))
$margin = 3
$crop = New-Object System.Drawing.Rectangle($margin, $margin, ($source.Width - 2 * $margin), ($source.Height - 2 * $margin))
foreach ($size in @(@(164, 314), @(246, 459), @(328, 604))) {
  $w = $size[0]; $h = $size[1]
  $canvas = New-Canvas $w $h
  $scale = [Math]::Max($w / $crop.Width, $h / $crop.Height)
  $sw = $w / $scale; $sh = $h / $scale
  $sx = $crop.X + ($crop.Width - $sw) / 2; $sy = $crop.Y + ($crop.Height - $sh) / 2
  $canvas[1].DrawImage($source, (New-Object System.Drawing.RectangleF(0, 0, $w, $h)), (New-Object System.Drawing.RectangleF($sx, $sy, $sw, $sh)), [System.Drawing.GraphicsUnit]::Pixel)
  $canvas[1].Dispose()
  Save-Bmp $canvas[0] (Join-Path $assets ("banner-{0}x{1}.bmp" -f $w, $h))
}
$source.Dispose()

# The small logo: the app icon on white, at the sizes Inno Setup suggests (55 x 58 at 100 percent).
$icon = [System.Drawing.Image]::FromFile((Join-Path $root 'src\ui\assets\logo.png'))
foreach ($size in @(@(55, 58), @(83, 87), @(110, 116))) {
  $w = $size[0]; $h = $size[1]
  $canvas = New-Canvas $w $h
  $side = [Math]::Min($w, $h) - 6
  $canvas[1].DrawImage($icon, [int](($w - $side) / 2), [int](($h - $side) / 2), $side, $side)
  $canvas[1].Dispose()
  Save-Bmp $canvas[0] (Join-Path $assets ("logo-{0}x{1}.bmp" -f $w, $h))
}
$icon.Dispose()
Write-Host 'Wrote scripts/installer/assets/*.bmp'
