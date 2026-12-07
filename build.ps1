param(
    [string] $OutputPath = (Join-Path $PSScriptRoot 'Bitfux_CSV-Statistikviewer.exe')
)

$ErrorActionPreference = 'Stop'
$compiler = @(
    "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

if (!$compiler) {
    throw 'Der C#-Compiler von .NET Framework 4 wurde nicht gefunden.'
}

$options = @(
    '/nologo'
    '/target:winexe'
    '/platform:anycpu'
    '/optimize+'
    '/codepage:65001'
    '/reference:System.Drawing.dll'
    '/reference:System.Windows.Forms.dll'
    '/reference:System.Web.Extensions.dll'
    "/out:$OutputPath"
)

$webRoot = Join-Path $PSScriptRoot 'src\web'
foreach ($name in @('index.html', 'style.css', 'parser.js', 'chart.js', 'app.js')) {
    $asset = Join-Path $webRoot $name
    if (!(Test-Path -LiteralPath $asset -PathType Leaf)) {
        throw "Die Programmdatei fehlt: $asset"
    }
    $options += "/resource:$asset,$name"
}

$logoRoot = Join-Path $PSScriptRoot 'Logo'
$appIcon = Join-Path $logoRoot 'Bitfux.ico'
$options += "/win32icon:$appIcon"
foreach ($name in @('bitfux_logo.png', 'Favicon_16x16.png', 'Favicon_32x32.png')) {
    $asset = Join-Path $logoRoot $name
    if (!(Test-Path -LiteralPath $asset -PathType Leaf)) {
        throw "Die Logodatei fehlt: $asset"
    }
    $options += "/resource:$asset,$name"
}

foreach ($name in @('LICENSE', 'LICENSE.de', 'LOGO-LICENSE.md')) {
    $asset = Join-Path $PSScriptRoot $name
    if (!(Test-Path -LiteralPath $asset -PathType Leaf)) {
        throw "Die Lizenzdatei fehlt: $asset"
    }
    $options += "/resource:$asset,$name"
}

$launcher = Join-Path $PSScriptRoot 'src\Launcher.cs'
& $compiler @options $launcher
if ($LASTEXITCODE -ne 0) {
    throw "Der Build ist fehlgeschlagen (Exitcode $LASTEXITCODE)."
}
