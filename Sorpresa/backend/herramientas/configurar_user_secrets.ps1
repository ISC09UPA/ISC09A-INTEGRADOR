<#
.SYNOPSIS
  Guarda las claves (secretos) del backend en .NET User Secrets: solo en esta PC, fuera del repositorio.

.DESCRIPTION
  Pide cada secreto en la consola. Los valores secretos se escriben ocultos (no se ven en pantalla
  ni quedan en el historial). Al final muestra SOLO los NOMBRES configurados y los que faltan, nunca los valores.

  Presiona Enter sin escribir nada para conservar el valor actual (u omitir uno opcional).

  Lo que NO es secreto (colas, contenedor, Issuer/Audience, umbrales, puertos...) ya está en
  ProyectoInteligente.API\appsettings*.json y no se pregunta aquí.

  Custom Vision: si existe %USERPROFILE%\.lockersmart\customvision.env, se ofrecen sus valores
  (ProjectId, PublishedName, TrainingEndpoint, TrainingKey) sin mostrarlos.

  Ubicación de los secretos: %APPDATA%\Microsoft\UserSecrets\97df31d3-c08c-4fcc-b894-8c7f26b5da4b\secrets.json

.EXAMPLE
  cd Sorpresa\backend
  powershell -ExecutionPolicy Bypass -File .\herramientas\configurar_user_secrets.ps1

.EXAMPLE
  # Solo revisar qué falta (no pide nada):
  powershell -ExecutionPolicy Bypass -File .\herramientas\configurar_user_secrets.ps1 -Revisar

.EXAMPLE
  # Solo algunas secciones:
  powershell -ExecutionPolicy Bypass -File .\herramientas\configurar_user_secrets.ps1 -Secciones CustomVision,Correo
#>
param(
  [ValidateSet('Base', 'Azure', 'CustomVision', 'Correo', 'Opcionales', 'Redis', 'AzureFace')]
  [string[]] $Secciones = @('Base', 'Azure', 'CustomVision', 'Correo', 'Opcionales'),
  [switch] $Revisar
)

$ErrorActionPreference = 'Stop'
$proyecto = Join-Path $PSScriptRoot '..\ProyectoInteligente.API\ProyectoInteligente.API.csproj'
if (-not (Test-Path $proyecto)) { throw "No se encontró $proyecto" }

$dotnet = Join-Path $env:LOCALAPPDATA 'Microsoft\dotnet\dotnet.exe'
if (-not (Test-Path $dotnet)) { $dotnet = 'dotnet' }

# Catálogo: Sección, Clave, ¿secreto?, ¿obligatoria?, ayuda.
$catalogo = @(
  @{ S = 'Base'; K = 'ConnectionStrings:DefaultConnection'; Sec = $true; Req = $true
     A = 'Azure SQL: Portal > Base de datos > Cadenas de conexión > ADO.NET (pon tu contraseña)  |  SQL local: Server=(localdb)\MSSQLLocalDB;Database=LockerSmart;Trusted_Connection=True;TrustServerCertificate=True' }
  @{ S = 'Base'; K = 'Jwt:Key'; Sec = $true; Req = $true
     A = 'Escribe "generar" para crear una clave aleatoria segura (recomendado).' }
  @{ S = 'Base'; K = 'Admin:Password'; Sec = $true; Req = $true
     A = 'Contraseña del administrador "lockeradmin" que se crea si no existe (mín. 8, letras y números).' }
  @{ S = 'Azure'; K = 'AzureServiceBus:ConnectionString'; Sec = $true; Req = $true
     A = 'Portal > Service Bus > Directivas de acceso compartido > backend > Cadena de conexión principal (abre lockers)' }
  @{ S = 'Azure'; K = 'AzureBlobStorage:ConnectionString'; Sec = $true; Req = $true
     A = 'Portal > Cuenta de almacenamiento > Claves de acceso > Cadena de conexión (fotos de registro)' }
  @{ S = 'CustomVision'; K = 'CustomVision:ProjectId'; Sec = $false; Req = $true; Env = 'CUSTOMVISION_PROJECT_ID'
     A = 'customvision.ai > engrane (Project Settings) > Project Id' }
  @{ S = 'CustomVision'; K = 'CustomVision:PredictionEndpoint'; Sec = $false; Req = $true
     A = 'Performance > Prediction URL: solo https://<recurso>.cognitiveservices.azure.com' }
  @{ S = 'CustomVision'; K = 'CustomVision:PredictionKey'; Sec = $true; Req = $true
     A = 'Performance > Prediction URL > Prediction-Key' }
  @{ S = 'CustomVision'; K = 'CustomVision:PublishedName'; Sec = $false; Req = $true; Env = 'CUSTOMVISION_PUBLISH_NAME'
     A = 'Nombre con el que publicaste la iteración' }
  @{ S = 'CustomVision'; K = 'CustomVision:TrainingEndpoint'; Sec = $false; Req = $false; Env = 'CUSTOMVISION_TRAINING_ENDPOINT'
     A = 'Opcional (registro con foto): engrane > Endpoint' }
  @{ S = 'CustomVision'; K = 'CustomVision:TrainingKey'; Sec = $true; Req = $false; Env = 'CUSTOMVISION_TRAINING_KEY'
     A = 'Opcional (registro con foto): engrane > Key' }
  @{ S = 'Correo'; K = 'Correo:Smtp:Host'; Sec = $false; Req = $false; A = 'ACS: smtp.azurecomm.net  |  Gmail: smtp.gmail.com' }
  @{ S = 'Correo'; K = 'Correo:Smtp:Usuario'; Sec = $false; Req = $false; A = 'ACS: <recurso>.<client-id>.<tenant-id>  |  Gmail: tu correo' }
  @{ S = 'Correo'; K = 'Correo:Smtp:Password'; Sec = $true; Req = $false; A = 'ACS: secreto de la app de Entra ID  |  Gmail: contraseña de aplicación' }
  @{ S = 'Correo'; K = 'Correo:Smtp:Remitente'; Sec = $false; Req = $false; A = 'ACS: DoNotReply@<guid>.azurecomm.net  |  Gmail: tu correo' }
  @{ S = 'Opcionales'; K = 'APPLICATIONINSIGHTS_CONNECTION_STRING'; Sec = $true; Req = $false
     A = 'Portal > Application Insights > Información general > Cadena de conexión' }
  @{ S = 'Opcionales'; K = 'ExpoPush:AccessToken'; Sec = $true; Req = $false; A = 'Solo si activaste "Enhanced push security" en expo.dev' }
  @{ S = 'Redis'; K = 'ConnectionStrings:Redis'; Sec = $true; Req = $false
     A = '<nombre>.redis.cache.windows.net:6380,password=<clave>,ssl=True,abortConnect=False (solo con varias instancias)' }
  @{ S = 'AzureFace'; K = 'AzureFace:Endpoint'; Sec = $false; Req = $false; A = 'Solo si FaceRecognition:Proveedor=AzureFace' }
  @{ S = 'AzureFace'; K = 'AzureFace:Key'; Sec = $true; Req = $false; A = 'Solo si FaceRecognition:Proveedor=AzureFace' }
)

function Get-NombresActuales {
  $salida = & $dotnet user-secrets list --json --project $proyecto 2>$null | Out-String
  $json = ($salida -split '//BEGIN')[-1] -split '//END' | Select-Object -First 1
  if ([string]::IsNullOrWhiteSpace($json)) { return @() }
  try { return @(($json | ConvertFrom-Json).PSObject.Properties | Where-Object { "$($_.Value)".Trim() } | ForEach-Object { $_.Name }) }
  catch { return @() }
}

function Read-EnvCustomVision {
  $ruta = Join-Path $env:USERPROFILE '.lockersmart\customvision.env'
  $mapa = @{}
  if (Test-Path $ruta) {
    foreach ($linea in Get-Content $ruta -Encoding UTF8) {
      if ($linea -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$' -and $Matches[2]) { $mapa[$Matches[1]] = $Matches[2].Trim('"') }
    }
  }
  return $mapa
}

function Read-Valor {
  param($Item, [bool] $Existe, [string] $Respaldo)
  Write-Host ''
  $marca = if ($Item.Req) { '' } else { ' (opcional)' }
  Write-Host "$($Item.K)$marca" -ForegroundColor Cyan
  if ($Item.A) { Write-Host "  $($Item.A)" -ForegroundColor DarkGray }
  $sufijo = if ($Existe) { '[Enter = conservar el actual]' }
            elseif ($Respaldo) { '[Enter = tomar de customvision.env]' }
            else { '[Enter = omitir]' }
  if ($Item.Sec) {
    $seguro = Read-Host -AsSecureString "  Valor (oculto) $sufijo"
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
    try { $valor = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  } else {
    $valor = Read-Host "  Valor $sufijo"
  }
  if ([string]::IsNullOrWhiteSpace($valor) -and -not $Existe -and $Respaldo) { $valor = $Respaldo }
  return $valor
}

function Set-Secreto {
  param([string] $Clave, [string] $Valor)
  if ([string]::IsNullOrWhiteSpace($Valor)) { Write-Host '  (sin cambios)' -ForegroundColor DarkGray; return }
  # El valor no se imprime ni queda en el historial de PowerShell (se leyó con Read-Host).
  & $dotnet user-secrets set $Clave $Valor.Trim() --project $proyecto | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "No se pudo guardar $Clave" }
  Write-Host '  guardado' -ForegroundColor Green
}

function New-ClaveJwt {
  $bytes = New-Object byte[] 48
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  [Convert]::ToBase64String($bytes)
}

function Show-Resumen {
  $actuales = Get-NombresActuales
  $faltanReq = @($catalogo | Where-Object { $_.Req -and $_.K -notin $actuales } | ForEach-Object { $_.K })
  $faltanOpc = @($catalogo | Where-Object { -not $_.Req -and $_.S -ne 'AzureFace' -and $_.K -notin $actuales } | ForEach-Object { $_.K })
  Write-Host ''
  Write-Host 'Claves configuradas en User Secrets (solo nombres):' -ForegroundColor Yellow
  $actuales | Sort-Object | ForEach-Object { "  [ok] $_" }
  if ($faltanReq.Count) {
    Write-Host 'Faltan (necesarias para probar todo):' -ForegroundColor Red
    $faltanReq | ForEach-Object { "  [ ] $_" }
  } else {
    Write-Host 'No falta ninguna clave necesaria.' -ForegroundColor Green
  }
  if ($faltanOpc.Count) {
    Write-Host 'Opcionales sin configurar:' -ForegroundColor DarkGray
    $faltanOpc | ForEach-Object { "  [-] $_" }
  }
}

if ($Revisar) { Show-Resumen; return }

Write-Host 'Configuración de User Secrets del backend LockerSmart' -ForegroundColor Yellow
Write-Host 'Los valores NO se guardan en el repositorio. No los compartas en chats.' -ForegroundColor Yellow

$actuales = Get-NombresActuales
$envCv = Read-EnvCustomVision
if ($envCv.Count -and $Secciones -contains 'CustomVision') {
  Write-Host 'Se encontró .lockersmart\customvision.env: se ofrecerán sus valores (no se muestran).' -ForegroundColor DarkGray
}

foreach ($item in $catalogo | Where-Object { $Secciones -contains $_.S }) {
  $respaldo = if ($item.Env) { $envCv[$item.Env] } else { $null }
  $valor = Read-Valor $item ($item.K -in $actuales) $respaldo
  if ($item.K -eq 'Jwt:Key' -and $valor -eq 'generar') {
    $valor = New-ClaveJwt
    Write-Host '  clave aleatoria generada' -ForegroundColor DarkGray
  }
  Set-Secreto $item.K $valor
}

Show-Resumen
Write-Host ''
Write-Host 'Listo. Arranca el backend con:  dotnet run --project ProyectoInteligente.API --launch-profile lan' -ForegroundColor Green
Write-Host '(perfil "lan" = escucha en 0.0.0.0:5106 para que el celular con Expo Go lo alcance)' -ForegroundColor DarkGray
