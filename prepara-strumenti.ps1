# Prepara gli strumenti di sviluppo che il progetto chiede, senza installare niente nel sistema
# e senza permessi di amministratore:
#   - SDK .NET del canale di global.json (11.0.100 -> canale 11.0)
#   - Node della versione di .nvmrc (24)
#   - Python della versione di .python-version (3.11), con uv, in un ambiente .venv nel progetto
#     con i pacchetti di requirements-dev.txt
# Finiscono in C:\src\.strumenti (la cartella accanto ai progetti, condivisa tra tutti):
#   .strumenti\dotnet      SDK .NET, piu' versioni affiancate
#   .strumenti\node-<n>    Node <n>
#   .strumenti\uv          uv (scarica Python e crea gli ambienti)
#   .strumenti\python      le versioni di Python scaricate da uv
# Per togliere tutto basta cancellare la cartella. Scarica solo quello che manca.
#
#   .\prepara-strumenti.ps1             prepara
#   .\prepara-strumenti.ps1 -Aggiorna   scarica anche le correzioni uscite dopo
#   -NodeArch x64                       Node x64 anche su ARM64 (in node-<n>-x64), per i progetti
#                                       con dipendenze native che non esistono per ARM64
#   . .\prepara-strumenti.ps1           (da un altro script) prepara e mette gli strumenti nel PATH
param([switch]$Aggiorna, [ValidateSet('', 'x64', 'arm64')][string]$NodeArch = '')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$progetto = $PSScriptRoot
$strumenti = if ($env:STRUMENTI_DIR) { $env:STRUMENTI_DIR } else { Join-Path (Split-Path -Parent $progetto) '.strumenti' }
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
New-Item -ItemType Directory -Force $strumenti | Out-Null

# ---- .NET ----
$globalJson = Join-Path $progetto 'global.json'
if (Test-Path $globalJson) {
  $versione = (Get-Content $globalJson -Raw | ConvertFrom-Json).sdk.version
  $canale = ($versione -split '\.')[0..1] -join '.'
  $dotnet = Join-Path $strumenti 'dotnet'
  $sdk = Join-Path $dotnet 'sdk'
  $presente = (Test-Path $sdk) -and @(Get-ChildItem $sdk -Directory | Where-Object Name -like "$canale.*").Count -gt 0
  if ($Aggiorna -or -not $presente) {
    Write-Host "SDK .NET $canale ($arch) in $dotnet"
    $script = Join-Path $env:TEMP 'dotnet-install.ps1'
    Invoke-WebRequest 'https://dot.net/v1/dotnet-install.ps1' -OutFile $script -UseBasicParsing
    & $script -Channel $canale -Quality GA -InstallDir $dotnet -Architecture $arch -NoPath
    Remove-Item $script -Force
  }
  $env:DOTNET_ROOT = $dotnet
  $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
  $env:PATH = "$dotnet;$env:PATH"
}

# ---- Node ----
$nvmrc = Join-Path $progetto '.nvmrc'
if (Test-Path $nvmrc) {
  $major = (Get-Content $nvmrc -Raw).Trim().TrimStart('v')
  $archNode = if ($NodeArch) { $NodeArch } else { $arch }
  $node = Join-Path $strumenti $(if ($archNode -eq $arch) { "node-$major" } else { "node-$major-$archNode" })
  $exe = Join-Path $node 'node.exe'
  if ($Aggiorna -or -not (Test-Path $exe)) {
    $base = "https://nodejs.org/dist/latest-v$major.x"
    $riga = (Invoke-RestMethod "$base/SHASUMS256.txt") -split "`n" | Where-Object { $_ -match "  node-v[\d.]+-win-$archNode\.zip$" }
    $hash, $file = -split $riga
    $attuale = if (Test-Path $exe) { & $exe --version } else { '' }
    if ($file -notlike "node-$attuale-*") {
      Write-Host "Node $file in $node"
      $zip = Join-Path $env:TEMP $file
      Invoke-WebRequest "$base/$file" -OutFile $zip -UseBasicParsing
      if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash.ToUpper()) { throw "Node: impronta SHA-256 diversa da quella pubblicata" }
      $tmp = "$node-nuovo"
      if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
      New-Item -ItemType Directory $tmp | Out-Null
      tar -xf $zip -C $tmp
      if ($LASTEXITCODE) { throw "Node: estrazione non riuscita" }
      Remove-Item $zip -Force
      if (Test-Path $node) { Remove-Item $node -Recurse -Force }
      Move-Item (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName $node
      Remove-Item $tmp -Recurse -Force
    }
  }
  $env:PATH = "$node;$env:PATH"
}

# ---- Python ----
$pythonVersion = Join-Path $progetto '.python-version'
if (Test-Path $pythonVersion) {
  $pyVersione = (Get-Content $pythonVersion -Raw).Trim()
  $uvDir = Join-Path $strumenti 'uv'
  $uv = Join-Path $uvDir 'uv.exe'
  if ($Aggiorna -or -not (Test-Path $uv)) {
    $file = "uv-$(if ($arch -eq 'arm64') { 'aarch64' } else { 'x86_64' })-pc-windows-msvc.zip"
    $base = 'https://github.com/astral-sh/uv/releases/latest/download'
    Write-Host "uv ($file) in $uvDir"
    $zip = Join-Path $env:TEMP $file
    Invoke-WebRequest "$base/$file" -OutFile $zip -UseBasicParsing
    $hash = (-split (Invoke-RestMethod "$base/$file.sha256"))[0]
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash.ToUpper()) { throw "uv: impronta SHA-256 diversa da quella pubblicata" }
    $tmp = "$uvDir-nuovo"
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    New-Item -ItemType Directory $tmp | Out-Null
    tar -xf $zip -C $tmp
    if ($LASTEXITCODE) { throw "uv: estrazione non riuscita" }
    Remove-Item $zip -Force
    if (Test-Path $uvDir) { Remove-Item $uvDir -Recurse -Force }
    Move-Item (Get-ChildItem $tmp -Recurse -Filter uv.exe | Select-Object -First 1).Directory.FullName $uvDir
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  }
  # Python solo quello scaricato da uv in .strumenti, mai quello di sistema.
  $env:UV_PYTHON_INSTALL_DIR = Join-Path $strumenti 'python'
  $env:UV_PYTHON_PREFERENCE = 'only-managed'
  $env:UV_CACHE_DIR = Join-Path $strumenti 'uv-cache'
  $venv = Join-Path $progetto '.venv'
  $py = Join-Path $venv 'Scripts\python.exe'
  $attuale = if (Test-Path $py) { & $py -c "import sys; print('%d.%d' % sys.version_info[:2])" } else { '' }
  if ($Aggiorna -or $attuale -ne $pyVersione) {
    Write-Host "Python $pyVersione in $venv"
    & $uv venv $venv --python $pyVersione --clear --quiet
    if ($LASTEXITCODE) { throw "Python: ambiente .venv non creato" }
  }
  $requisiti = Join-Path $progetto 'requirements-dev.txt'
  if (Test-Path $requisiti) {
    & $uv pip install --python $py -r $requisiti --quiet
    if ($LASTEXITCODE) { throw "Python: pacchetti di requirements-dev.txt non installati" }
  }
  $env:VIRTUAL_ENV = $venv
  $env:PATH = "$(Join-Path $venv 'Scripts');$uvDir;$env:PATH"
}

Write-Host "Strumenti pronti in $strumenti"
