param([string]$Sdk = "$env:USERPROFILE\.nuget\packages\microsoft.web.webview2\1.0.3537.50")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "game\window"
$compiler = Join-Path $env:WINDIR "Microsoft.NET\Framework\v4.0.30319\csc.exe"
if (-not (Test-Path -LiteralPath "$Sdk\lib\net462\Microsoft.Web.WebView2.Core.dll")) {
  throw "Supply -Sdk with the extracted Microsoft.Web.WebView2 1.0.3537.50 NuGet package."
}
New-Item -ItemType Directory -Path $out -Force | Out-Null
foreach ($part in "Core", "WinForms") {
  Copy-Item -LiteralPath "$Sdk\lib\net462\Microsoft.Web.WebView2.$part.dll" -Destination $out
}
foreach ($arch in "x86","x64","arm64") {
  $native = "runtimes\win-$arch\native"
  New-Item -ItemType Directory -Path "$out\$native" -Force | Out-Null
  Copy-Item -LiteralPath "$Sdk\$native\WebView2Loader.dll" -Destination "$out\$native"
}
foreach ($notice in "LICENSE","NOTICE") {
  Copy-Item -LiteralPath "$Sdk\$notice.txt" -Destination "$out\WebView2-$notice.txt"
}
& $compiler /nologo /target:winexe /platform:anycpu /optimize+ /codepage:65001 /warnaserror+ `
  "/out:$out\SweetsParty.exe" "/reference:$out\Microsoft.Web.WebView2.Core.dll" `
  "/reference:$out\Microsoft.Web.WebView2.WinForms.dll" /reference:System.Windows.Forms.dll `
  /reference:System.Drawing.dll "$root\development\windows\GameWindow.cs"
if ($LASTEXITCODE -ne 0) { throw "Game window compilation failed." }
