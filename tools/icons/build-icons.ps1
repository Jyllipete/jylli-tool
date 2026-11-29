# Rebuilds the Windows icons and the NSIS wizard bitmaps from the two master images:
#   assets/icon.png         the mark on its dark ground   -> installer-sidebar.bmp, installer-header.bmp
#   assets/transparent.png  the mark with no background   -> assets/icon.ico (brightened, so it shows on a dark taskbar)
#                                                            and assets/transparent.ico (as drawn)
# Replace a master image, then run:  powershell -ExecutionPolicy Bypass -File tools/icons/build-icons.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$assets = Join-Path $root 'assets'
$sizes = 16, 20, 24, 32, 40, 48, 64, 128, 256

function Read-Image($path) {
    # through memory, so the file is not locked and can be written back
    $stream = New-Object IO.MemoryStream (, [IO.File]::ReadAllBytes($path))
    return [Drawing.Image]::FromStream($stream)
}

function Resize-Image($source, [int]$size, [double]$crop) {
    $bmp = New-Object Drawing.Bitmap $size, $size, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'; $g.SmoothingMode = 'HighQuality'
    $wrap = New-Object Drawing.Imaging.ImageAttributes
    $wrap.SetWrapMode([Drawing.Drawing2D.WrapMode]::TileFlipXY)
    $w = $source.Width * $crop; $x = ($source.Width - $w) / 2
    $target = New-Object Drawing.Rectangle 0, 0, $size, $size
    $g.DrawImage($source, $target, [single]$x, [single]$x, [single]$w, [single]$w, [Drawing.GraphicsUnit]::Pixel, $wrap)
    $g.Dispose()
    return $bmp
}

# Lifts the colours of the transparent mark (a gamma below 1 raises the deep navy far more than the highlights) and gives the
# darkest edge a slight violet floor. Shape and alpha are untouched.
function Brighten($source, [double]$gamma, [double]$floor) {
    $in = New-Object Drawing.Bitmap $source
    $out = New-Object Drawing.Bitmap $in.Width, $in.Height, ([Drawing.Imaging.PixelFormat]::Format32bppArgb)
    for ($y = 0; $y -lt $in.Height; $y++) {
        for ($x = 0; $x -lt $in.Width; $x++) {
            $p = $in.GetPixel($x, $y)
            if ($p.A -eq 0) { continue }
            $r = [Math]::Pow($p.R / 255.0, $gamma); $g = [Math]::Pow($p.G / 255.0, $gamma); $b = [Math]::Pow($p.B / 255.0, $gamma)
            $fr = $floor * 0.55; $fg = $floor * 0.48
            $out.SetPixel($x, $y, [Drawing.Color]::FromArgb($p.A,
                [int](255 * ($fr + (1 - $fr) * $r)), [int](255 * ($fg + (1 - $fg) * $g)), [int](255 * ($floor + (1 - $floor) * $b))))
        }
    }
    $in.Dispose()
    return $out
}

# An .ico with one PNG entry per size. The crop trims the empty margin so the mark stays readable on a taskbar.
function Write-Ico($source, $path, [double]$smallCrop, [double]$largeCrop) {
    $images = foreach ($s in $sizes) {
        $bmp = Resize-Image $source $s $(if ($s -le 48) { $smallCrop } else { $largeCrop })
        $ms = New-Object IO.MemoryStream
        $bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        , $ms.ToArray()
    }
    $out = New-Object IO.MemoryStream
    $w = New-Object IO.BinaryWriter $out
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($i = 0; $i -lt $sizes.Count; $i++) {
        $dim = [byte]$(if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] })
        $w.Write($dim); $w.Write($dim); $w.Write([byte]0); $w.Write([byte]0)
        $w.Write([uint16]1); $w.Write([uint16]32)
        $w.Write([uint32]$images[$i].Length); $w.Write([uint32]$offset)
        $offset += $images[$i].Length
    }
    foreach ($img in $images) { $w.Write([byte[]]$img) }
    $w.Flush()
    [IO.File]::WriteAllBytes($path, $out.ToArray())
}

$dark = Read-Image (Join-Path $assets 'icon.png')
$clear = Read-Image (Join-Path $assets 'transparent.png')

# icon.png must really be a PNG (an export saved as JPEG under that name is converted)
if ($dark.RawFormat.Guid -ne [Drawing.Imaging.ImageFormat]::Png.Guid) {
    $copy = Resize-Image $dark $dark.Width 1.0
    $copy.Save((Join-Path $assets 'icon.png'), [Drawing.Imaging.ImageFormat]::Png)
    $copy.Dispose()
    Write-Host 'icon.png converted to PNG'
}

Write-Ico (Brighten $clear 0.62 0.12) (Join-Path $assets 'icon.ico') 0.72 0.72     # exe, shortcuts, taskbar, tray, setup
Write-Ico $clear (Join-Path $assets 'transparent.ico') 0.72 1.0

# NSIS wizard bitmaps: the dark art fades into the wizard's ground so no square edge shows.
function Add-Mark($base, $file, [int]$x, [int]$y, [int]$size) {
    $art = Resize-Image $dark $size 0.8
    $bmp = Read-Image (Join-Path $PSScriptRoot $base)     # the wizard art without a mark
    $canvas = New-Object Drawing.Bitmap $bmp.Width, $bmp.Height, ([Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g = [Drawing.Graphics]::FromImage($canvas)
    $g.DrawImage($bmp, 0, 0, $bmp.Width, $bmp.Height)
    $g.Dispose()
    $r = $size / 2.0
    for ($j = 0; $j -lt $size; $j++) {
        for ($i = 0; $i -lt $size; $i++) {
            $px = $x + $i; $py = $y + $j
            if ($px -lt 0 -or $py -lt 0 -or $px -ge $canvas.Width -or $py -ge $canvas.Height) { continue }
            $d = [Math]::Sqrt([Math]::Pow($i + 0.5 - $r, 2) + [Math]::Pow($j + 0.5 - $r, 2)) / $r
            $t = [Math]::Max(0.0, [Math]::Min(1.0, (1.0 - $d) / 0.3))
            if ($t -le 0) { continue }
            $a = $art.GetPixel($i, $j); $b = $canvas.GetPixel($px, $py)
            # lighten blend: only what is brighter than the ground comes through
            $c = [Drawing.Color]::FromArgb(
                [int]($b.R + [Math]::Max(0, $a.R - $b.R) * $t),
                [int]($b.G + [Math]::Max(0, $a.G - $b.G) * $t),
                [int]($b.B + [Math]::Max(0, $a.B - $b.B) * $t))
            $canvas.SetPixel($px, $py, $c)
        }
    }
    $canvas.Save((Join-Path $assets $file), [Drawing.Imaging.ImageFormat]::Bmp)
    $canvas.Dispose(); $art.Dispose()
}

Add-Mark 'sidebar-base.bmp' 'installer-sidebar.bmp' 6 148 152
Add-Mark 'header-base.bmp' 'installer-header.bmp' 108 0 36
Write-Host 'Icons rebuilt.'
