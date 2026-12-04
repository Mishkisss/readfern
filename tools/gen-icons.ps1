Add-Type -AssemblyName System.Drawing

$outDir = "C:\Users\1\reader-extension\icons"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-RoundedPath([System.Drawing.Rectangle]$r, [int]$radius) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $radius * 2
    $p.AddArc($r.X, $r.Y, $d, $d, 180, 90)
    $p.AddArc($r.Right - $d, $r.Y, $d, $d, 270, 90)
    $p.AddArc($r.Right - $d, $r.Bottom - $d, $d, $d, 0, 90)
    $p.AddArc($r.X, $r.Bottom - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

function New-Icon([int]$size, [string]$path) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    # Rounded square with a blue-to-teal gradient.
    $pad = [Math]::Max(1, [int]($size * 0.05))
    $r = New-Object System.Drawing.Rectangle($pad, $pad, ($size - 2 * $pad), ($size - 2 * $pad))
    $rad = [Math]::Max(2, [int]($size * 0.21))
    $bgPath = New-RoundedPath $r $rad
    $c1 = [System.Drawing.Color]::FromArgb(255, 37, 99, 235)
    $c2 = [System.Drawing.Color]::FromArgb(255, 13, 148, 136)
    $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush($r, $c1, $c2, 45)
    $g.FillPath($bg, $bgPath)
    $bg.Dispose()
    $bgPath.Dispose()

    # White page.
    $pw = [Math]::Max(4, [int]($size * 0.50))
    $ph = [Math]::Max(5, [int]($size * 0.64))
    $px = [int](($size - $pw) / 2)
    $py = [int](($size - $ph) / 2)
    $pr = New-Object System.Drawing.Rectangle($px, $py, $pw, $ph)
    $pageRad = [Math]::Max(1, [int]($size * 0.06))
    $pagePath = New-RoundedPath $pr $pageRad
    $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
    $g.FillPath($white, $pagePath)
    $white.Dispose()
    $pagePath.Dispose()

    # Text lines on the page (skipped at 16px, where they would just blur).
    if ($size -ge 32) {
        $lineBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 30, 64, 170))
        $lineH = [Math]::Max(1, [int]($size * 0.055))
        $gap = [Math]::Max(1, [int]($size * 0.05))
        $lineW = [int]($pw * 0.60)
        $lineX = $px + [int]($pw * 0.20)
        $lines = 3
        $totalH = ($lines * $lineH) + (($lines - 1) * $gap)
        $lineY = $py + [int](($ph - $totalH) / 2)
        for ($i = 0; $i -lt $lines; $i++) {
            $w = $lineW
            if ($i -eq ($lines - 1)) { $w = [int]($lineW * 0.62) }
            $lr = New-Object System.Drawing.Rectangle($lineX, $lineY, $w, $lineH)
            $g.FillRectangle($lineBrush, $lr)
            $lineY = $lineY + $lineH + $gap
        }
        $lineBrush.Dispose()
    }

    $g.Dispose()
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

New-Icon 16  (Join-Path $outDir "icon16.png")
New-Icon 48  (Join-Path $outDir "icon48.png")
New-Icon 128 (Join-Path $outDir "icon128.png")

Get-ChildItem $outDir | Select-Object Name, Length
