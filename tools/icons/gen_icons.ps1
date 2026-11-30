# Ability icons for the fantasy hero shooter (SDXL through the pipeline's gen-image.ps1).
# Reads icons.json (name, palette, subject) and paints each one at the given seeds.
# A record may also carry "neg", things that picture must not show, and "loose": true, which drops
# the call for one centred subject (for pictures of several small things, or of a wide sweep).
# Original designs only: no existing game, studio or artist is named in any prompt.
# ASCII only (Windows PowerShell 5.1).
[CmdletBinding()]
param(
    [string[]]$Only = @(),
    [long[]]$Seeds = @(11, 22, 33),
    [string]$List = 'C:\GameDev\work\hero_shooter\icons\icons.json',
    [string]$OutDir = 'C:\GameDev\work\hero_shooter\icons\raw',
    [string]$Style = 'fantasy game ability icon, {0}, {1}, bold simple centered composition, one clear subject, strong readable silhouette, glowing magical effect, dark vignette background, stylized hand-painted digital illustration, thick confident brush strokes, vibrant saturated colors, dramatic rim lighting, high contrast',
    [string]$Loose = 'fantasy game ability icon, {0}, {1}, bold simple composition, strong readable shapes, glowing magical effect, dark vignette background, stylized hand-painted digital illustration, thick confident brush strokes, vibrant saturated colors, dramatic rim lighting, high contrast',
    [string]$Negative = 'text, letters, numbers, watermark, logo, signature, frame, border, user interface, multiple panels, grid, collage, photo, photorealistic, blurry, lowres, jpeg artifacts, cluttered, busy background, washed out, pale, deformed hands, extra limbs',
    [switch]$Stop
)
$ErrorActionPreference = 'Stop'
. 'C:\GameDev\tools\_common.ps1'
$gen = 'C:\GameDev\tools\gen-image.ps1'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$items = Get-Content -LiteralPath $List -Raw | ConvertFrom-Json
$failed = 0
$made = 0
foreach ($item in $items) {
    if ($Only.Count -and ($Only -notcontains $item.name)) { continue }
    foreach ($s in $Seeds) {
        $out = Join-Path $OutDir ("{0}_s{1}.png" -f $item.name, $s)
        if (Test-Path -LiteralPath $out) { Write-Host "skip $out"; continue }
        $look = $Style
        if ($item.PSObject.Properties['loose'] -and $item.loose) { $look = $Loose }
        $prompt = $look -f $item.subject, $item.pal
        $avoid = $Negative
        if ($item.PSObject.Properties['neg'] -and $item.neg) { $avoid = $item.neg + ', ' + $Negative }
        try {
            & $gen -Prompt $prompt -Negative $avoid -Out $out -Seed $s -Raw -KeepRunning -Width 1024 -Height 1024 | Out-Null
            $made++
            Write-Host ("done {0}_s{1}" -f $item.name, $s)
        } catch {
            $failed++
            Write-Host ("FAILED {0}: {1}" -f $out, $_.Exception.Message)
        }
    }
}
Write-Host ("made {0}, failed {1}" -f $made, $failed)
if ($Stop) { & 'C:\GameDev\tools\gpu-stop.ps1' }
