<#
.SYNOPSIS
  Publica el backend en Azure App Service a mano: dotnet publish + zip deploy + prueba de humo.

.DESCRIPTION
  Alternativa sencilla al CD de GitHub Actions (.github/workflows/sorpresa-locker-cd.yml). No sube secretos:
  quita appsettings.Development.json y appsettings.Example.json del paquete.
  Al terminar consulta /api/salud (debe decir "ok") y /api/lockers (debe responder 401).

  Requisitos: .NET 10 SDK, Azure CLI y "az login".

.EXAMPLE
  cd Sorpresa\backend\herramientas\app_service
  powershell -ExecutionPolicy Bypass -File .\publicar_app_service.ps1 -ResourceGroup rg-lockersmart -AppName lockersmart-api-123
#>
param(
  [Parameter(Mandatory)] [string] $ResourceGroup,
  [Parameter(Mandatory)] [string] $AppName,
  [switch] $SinPrueba
)

$ErrorActionPreference = 'Stop'
$proyecto = Join-Path $PSScriptRoot '..\..\ProyectoInteligente.API\ProyectoInteligente.API.csproj'
$dotnet = Join-Path $env:LOCALAPPDATA 'Microsoft\dotnet\dotnet.exe'
if (-not (Test-Path $dotnet)) { $dotnet = 'dotnet' }
if (-not (Get-Command az -ErrorAction SilentlyContinue)) { throw 'Instala Azure CLI: winget install -e --id Microsoft.AzureCLI' }
& az account show -o none 2>$null
if ($LASTEXITCODE -ne 0) { throw 'Primero inicia sesión en Azure:  az login' }

$salida = Join-Path $env:TEMP 'lockersmart-publish'
$zip = Join-Path $env:TEMP 'lockersmart-api.zip'
Remove-Item $salida, $zip -Recurse -Force -ErrorAction SilentlyContinue

Write-Host '1/3 Compilando (dotnet publish -c Release)...' -ForegroundColor Yellow
& $dotnet publish $proyecto -c Release -o $salida --nologo -v q
if ($LASTEXITCODE -ne 0) { throw 'Falló dotnet publish.' }
Remove-Item (Join-Path $salida 'appsettings.Development.json'), (Join-Path $salida 'appsettings.Example.json') -Force -ErrorAction SilentlyContinue
Compress-Archive -Path (Join-Path $salida '*') -DestinationPath $zip -Force

Write-Host '2/3 Subiendo a App Service (zip deploy)...' -ForegroundColor Yellow
& az webapp deploy -g $ResourceGroup -n $AppName --src-path $zip --type zip --restart true -o none
if ($LASTEXITCODE -ne 0) { throw 'Falló az webapp deploy. Revisa el Log stream en el portal.' }
Remove-Item $salida, $zip -Recurse -Force -ErrorAction SilentlyContinue

$api = 'https://' + (& az webapp show -g $ResourceGroup -n $AppName --query defaultHostName -o tsv)
if ($SinPrueba) { Write-Host "Publicado en $api" -ForegroundColor Green; return }

Write-Host "3/3 Probando $api/api/salud (hasta 3 min, el primer arranque aplica migraciones)..." -ForegroundColor Yellow
$salud = $null
for ($i = 0; $i -lt 18 -and -not $salud; $i++) {
  try { $salud = Invoke-RestMethod "$api/api/salud" -TimeoutSec 15 } catch { Start-Sleep -Seconds 10 }
}
if (-not $salud) { throw "La API no respondió. Portal > $AppName > Supervisión > Secuencia de registro (Log stream): busca 'Faltan claves'." }
Write-Host "  /api/salud -> estado=$($salud.estado) baseDatos=$($salud.baseDatos.ok)" -ForegroundColor Green

try { Invoke-WebRequest "$api/api/lockers" -UseBasicParsing -TimeoutSec 15 | Out-Null; $codigo = 200 }
catch { $codigo = [int]$_.Exception.Response.StatusCode }
if ($codigo -eq 401) { Write-Host '  /api/lockers -> 401 (vivo y protegido)' -ForegroundColor Green }
else { Write-Host "  /api/lockers -> $codigo (se esperaba 401)" -ForegroundColor Red }

Write-Host ''
Write-Host "Listo. Pon en Frontend/mobile/.env:  EXPO_PUBLIC_API_URL=$api" -ForegroundColor Green
