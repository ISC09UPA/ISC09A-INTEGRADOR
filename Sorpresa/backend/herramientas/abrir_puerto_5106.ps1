<#
.SYNOPSIS
  Permite el puerto TCP 5106 (backend local) en el Firewall de Windows para que el celular lo alcance.
  Ejecutar en PowerShell COMO ADMINISTRADOR. Para quitarlo: -Quitar

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\herramientas\abrir_puerto_5106.ps1
#>
param([switch] $Quitar)
$ErrorActionPreference = 'Stop'
$nombre = 'LockerSmart API 5106'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw 'Abre PowerShell como Administrador (clic derecho > Ejecutar como administrador) y vuelve a correr este script.' }

Remove-NetFirewallRule -DisplayName $nombre -ErrorAction SilentlyContinue
if ($Quitar) { Write-Host 'Regla eliminada.' -ForegroundColor Green; return }

New-NetFirewallRule -DisplayName $nombre -Direction Inbound -Protocol TCP -LocalPort 5106 -Action Allow -Profile Private, Domain | Out-Null
Write-Host "Regla '$nombre' creada (redes privadas)." -ForegroundColor Green

$publicas = Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' }
if ($publicas) {
  Write-Host ''
  Write-Host "Tu red '$($publicas[0].Name)' está marcada como PÚBLICA y la regla no aplica ahí." -ForegroundColor DarkYellow
  Write-Host 'Cámbiala a privada (solo si es tu red de casa/escuela de confianza):' -ForegroundColor DarkYellow
  Write-Host "  Set-NetConnectionProfile -InterfaceIndex $($publicas[0].InterfaceIndex) -NetworkCategory Private" -ForegroundColor DarkYellow
}
