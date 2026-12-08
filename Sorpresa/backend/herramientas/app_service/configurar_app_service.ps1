<#
.SYNOPSIS
  Deja listo el App Service de LockerSmart: ajustes generales + variables de entorno (App Settings).

.DESCRIPTION
  1. (Opcional, -Crear) crea el grupo de recursos, el plan Linux y la Web App con .NET 10.
  2. Ajustes generales: Web sockets, Always On, HTTP/2, TLS 1.2, FTPS desactivado, Solo HTTPS,
     comprobación de estado /api/salud y pila .NET 10 (Linux).
  3. App Settings desde appsettings.appservice.json (formato Seccion__Clave):
       - Los valores NO vacíos del archivo se aplican tal cual.
       - Los vacíos (secretos) NUNCA se aplican vacíos: con -CopiarDeUserSecrets se toman de tus
         .NET User Secrets de esta PC; si no, se dejan como estén en Azure.
       - Si App Service no tiene Jwt__Key, se genera una aleatoria nueva.
  Los valores viajan a "az" en un archivo temporal que se borra al terminar y nunca se muestran.
  Al final lista por NOMBRE lo que aún falta en Azure.

  Requisitos: Azure CLI (az) y haber hecho "az login".

.EXAMPLE
  cd Sorpresa\backend\herramientas\app_service
  # App ya creada en el portal; copia los secretos desde tus User Secrets:
  powershell -ExecutionPolicy Bypass -File .\configurar_app_service.ps1 -ResourceGroup rg-lockersmart -AppName lockersmart-api-123 -CopiarDeUserSecrets

.EXAMPLE
  # Crear todo desde cero (plan B1 Linux):
  powershell -ExecutionPolicy Bypass -File .\configurar_app_service.ps1 -ResourceGroup rg-lockersmart -AppName lockersmart-api-123 -Crear -Location mexicocentral

.EXAMPLE
  # Solo ver qué falta (no cambia nada):
  powershell -ExecutionPolicy Bypass -File .\configurar_app_service.ps1 -ResourceGroup rg-lockersmart -AppName lockersmart-api-123 -Revisar
#>
param(
  [Parameter(Mandatory)] [string] $ResourceGroup,
  [Parameter(Mandatory)] [string] $AppName,
  [switch] $Crear,
  [string] $Location = 'mexicocentral',
  [string] $Plan = 'plan-lockersmart',
  [string] $Sku = 'B1',
  [switch] $CopiarDeUserSecrets,
  [switch] $Revisar,
  [switch] $Reiniciar
)

$ErrorActionPreference = 'Stop'
$plantilla = Join-Path $PSScriptRoot 'appsettings.appservice.json'
$proyecto = Join-Path $PSScriptRoot '..\..\ProyectoInteligente.API\ProyectoInteligente.API.csproj'
$obligatorias = @(
  'ConnectionStrings__DefaultConnection', 'Jwt__Key', 'Admin__Password',
  'AzureServiceBus__ConnectionString', 'AzureBlobStorage__ConnectionString',
  'CustomVision__ProjectId', 'CustomVision__PredictionEndpoint', 'CustomVision__PredictionKey', 'CustomVision__PublishedName'
)

if (-not (Get-Command az -ErrorAction SilentlyContinue)) {
  throw 'No se encontró Azure CLI. Instálalo: winget install -e --id Microsoft.AzureCLI  (y cierra/abre la terminal)'
}

function Invoke-Az {
  # Ejecuta az sin imprimir su salida (puede contener valores) y falla si az falla.
  & az @args -o none
  if ($LASTEXITCODE -ne 0) { throw "Falló: az $($args[0..2] -join ' ') ..." }
}

function Get-NombresAppService {
  $nombres = & az webapp config appsettings list -g $ResourceGroup -n $AppName --query '[].name' -o tsv
  if ($LASTEXITCODE -ne 0) { throw 'No se pudieron leer las App Settings (¿nombre o grupo correctos?).' }
  return @($nombres | Where-Object { $_ })
}

function Get-UserSecrets {
  $dotnet = Join-Path $env:LOCALAPPDATA 'Microsoft\dotnet\dotnet.exe'
  if (-not (Test-Path $dotnet)) { $dotnet = 'dotnet' }
  $salida = & $dotnet user-secrets list --json --project $proyecto 2>$null | Out-String
  $json = ($salida -split '//BEGIN')[-1] -split '//END' | Select-Object -First 1
  $mapa = @{}
  if (-not [string]::IsNullOrWhiteSpace($json)) {
    ($json | ConvertFrom-Json).PSObject.Properties | ForEach-Object { if ("$($_.Value)".Trim()) { $mapa[$_.Name] = "$($_.Value)" } }
  }
  return $mapa
}

function New-ClaveJwt {
  $bytes = New-Object byte[] 48
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [Convert]::ToBase64String($bytes)
}

function Write-JsonTemporal($objeto) {
  $ruta = Join-Path $env:TEMP ("lockersmart-" + [guid]::NewGuid().ToString('N') + '.json')
  [IO.File]::WriteAllText($ruta, (ConvertTo-Json -InputObject $objeto -Depth 5), (New-Object System.Text.UTF8Encoding $false))
  return $ruta
}

& az account show -o none 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Primero inicia sesión en Azure:  az login' }

if ($Revisar) {
  $existentes = Get-NombresAppService
  $faltan = $obligatorias | Where-Object { $_ -notin $existentes }
  Write-Host "App Settings en $AppName (solo nombres):" -ForegroundColor Yellow
  $existentes | Sort-Object | ForEach-Object { "  [ok] $_" }
  if ($faltan) { Write-Host 'Faltan (obligatorias):' -ForegroundColor Red; $faltan | ForEach-Object { "  [ ] $_" } }
  else { Write-Host 'No falta ninguna obligatoria.' -ForegroundColor Green }
  return
}

# 1. Crear recursos (opcional)
if ($Crear) {
  Write-Host "Creando (si no existen) $ResourceGroup / $Plan / $AppName en $Location ..." -ForegroundColor Yellow
  Invoke-Az group create -n $ResourceGroup -l $Location
  & az appservice plan show -g $ResourceGroup -n $Plan -o none 2>$null
  if ($LASTEXITCODE -ne 0) { Invoke-Az appservice plan create -g $ResourceGroup -n $Plan -l $Location --is-linux --sku $Sku }
  & az webapp show -g $ResourceGroup -n $AppName -o none 2>$null
  if ($LASTEXITCODE -ne 0) {
    # El runtime va en un archivo de configuración (paso 2) para evitar problemas con "|" en PowerShell.
    Invoke-Az webapp create -g $ResourceGroup -p $Plan -n $AppName --runtime 'DOTNETCORE:10.0'
  }
}

# 2. Ajustes generales
Write-Host 'Aplicando ajustes generales (Web sockets, Always On, HTTPS, health check, .NET 10)...' -ForegroundColor Yellow
$esLinux = (& az webapp show -g $ResourceGroup -n $AppName --query reserved -o tsv) -eq 'true'
if ($LASTEXITCODE -ne 0) { throw "No existe la Web App $AppName en $ResourceGroup. Créala en el portal o usa -Crear." }
Invoke-Az webapp config set -g $ResourceGroup -n $AppName --web-sockets-enabled true --always-on true `
  --http20-enabled true --min-tls-version 1.2 --ftps-state Disabled
$generales = @{ healthCheckPath = '/api/salud' }
if ($esLinux) { $generales.linuxFxVersion = 'DOTNETCORE|10.0' }
else { Write-Host '  Plan Windows: elige ".NET 10" en Configuración > Configuración general > Pila.' -ForegroundColor DarkYellow }
$tmpGen = Write-JsonTemporal $generales
try { Invoke-Az webapp config set -g $ResourceGroup -n $AppName --generic-configurations "@$tmpGen" }
finally { Remove-Item $tmpGen -Force -ErrorAction SilentlyContinue }
Invoke-Az webapp update -g $ResourceGroup -n $AppName --https-only true

# 3. App Settings
Write-Host 'Aplicando App Settings...' -ForegroundColor Yellow
$existentes = Get-NombresAppService
$secretosLocales = if ($CopiarDeUserSecrets) { Get-UserSecrets } else { @{} }
$aplicar = New-Object System.Collections.Generic.List[object]
$copiados = @(); $omitidos = @()

foreach ($item in Get-Content $plantilla -Raw -Encoding UTF8 | ConvertFrom-Json) {
  $valor = "$($item.value)"
  if (-not $valor) {
    $claveLocal = $item.name -replace '__', ':'
    if ($secretosLocales.ContainsKey($claveLocal)) { $valor = $secretosLocales[$claveLocal]; $copiados += $item.name }
    elseif ($item.name -eq 'Jwt__Key' -and $item.name -notin $existentes) { $valor = New-ClaveJwt; $copiados += 'Jwt__Key (generada)' }
  }
  if ($valor) { $aplicar.Add(@{ name = $item.name; value = $valor; slotSetting = $false }) }
  elseif ($item.name -notin $existentes) { $omitidos += $item.name }
}

$tmp = Write-JsonTemporal $aplicar.ToArray()
try { Invoke-Az webapp config appsettings set -g $ResourceGroup -n $AppName --settings "@$tmp" }
finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }

Write-Host "  $($aplicar.Count) App Settings aplicadas." -ForegroundColor Green
if ($copiados) { Write-Host '  Tomadas de tus User Secrets (solo nombres):' -ForegroundColor DarkGray; $copiados | ForEach-Object { "    $_" } }

$existentes = Get-NombresAppService
$faltan = $obligatorias | Where-Object { $_ -notin $existentes }
if ($faltan) {
  Write-Host ''
  Write-Host 'FALTAN estas obligatorias en App Service (agrégalas en el portal o con -CopiarDeUserSecrets):' -ForegroundColor Red
  $faltan | ForEach-Object { "  [ ] $_" }
}
$opcionales = $omitidos | Where-Object { $_ -notin $obligatorias -and $_ -notin $existentes }
if ($opcionales) { Write-Host 'Opcionales vacías (no se tocaron):' -ForegroundColor DarkGray; $opcionales | ForEach-Object { "  [-] $_" } }

if ($Reiniciar) { Invoke-Az webapp restart -g $ResourceGroup -n $AppName; Write-Host 'App reiniciada.' -ForegroundColor Green }

$hostApp = & az webapp show -g $ResourceGroup -n $AppName --query defaultHostName -o tsv
Write-Host ''
Write-Host "Listo. URL de la API: https://$hostApp" -ForegroundColor Green
Write-Host "Siguiente: publicar con  .\publicar_app_service.ps1 -ResourceGroup $ResourceGroup -AppName $AppName" -ForegroundColor DarkGray
