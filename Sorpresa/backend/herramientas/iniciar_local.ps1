<#
.SYNOPSIS
  Arranca el backend para probar la app con "npx expo start" desde el celular.

.DESCRIPTION
  1. Revisa (solo nombres) qué User Secrets faltan.
  2. Muestra la IP de esta PC y la URL que usará el celular.
  3. Avisa si el puerto 5106 no está permitido en el Firewall (ver abrir_puerto_5106.ps1).
  4. Ejecuta: dotnet run --project ProyectoInteligente.API --launch-profile lan  (0.0.0.0:5106)

.EXAMPLE
  cd Sorpresa\backend
  powershell -ExecutionPolicy Bypass -File .\herramientas\iniciar_local.ps1
#>
$ErrorActionPreference = 'Stop'
$dotnet = Join-Path $env:LOCALAPPDATA 'Microsoft\dotnet\dotnet.exe'
if (-not (Test-Path $dotnet)) { $dotnet = 'dotnet' }

& (Join-Path $PSScriptRoot 'configurar_user_secrets.ps1') -Revisar

$ips = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.PrefixOrigin -ne 'WellKnown' } |
  Sort-Object { if ($_.InterfaceAlias -match 'Wi-?Fi|WLAN|Inal') { 0 } else { 1 } } |
  ForEach-Object { "$($_.IPAddress)  ($($_.InterfaceAlias))" })
Write-Host ''
Write-Host 'IP de esta PC (el celular debe estar en la MISMA red Wi-Fi):' -ForegroundColor Yellow
$ips | ForEach-Object { "  http://$_".Replace('  (', ':5106  (') }
Write-Host '  La app la detecta sola con "npx expo start" (no hace falta cambiar .env).' -ForegroundColor DarkGray

$regla = Get-NetFirewallRule -DisplayName 'LockerSmart API 5106' -ErrorAction SilentlyContinue
if (-not $regla) {
  Write-Host ''
  Write-Host 'AVISO: el puerto 5106 no tiene regla en el Firewall. Si el celular no conecta, ejecuta COMO ADMINISTRADOR:' -ForegroundColor DarkYellow
  Write-Host '  powershell -ExecutionPolicy Bypass -File .\herramientas\abrir_puerto_5106.ps1' -ForegroundColor DarkYellow
}

Write-Host ''
Write-Host 'Iniciando backend en http://0.0.0.0:5106 (Ctrl+C para detener)...' -ForegroundColor Green
& $dotnet run --project (Join-Path $PSScriptRoot '..\ProyectoInteligente.API') --launch-profile lan
