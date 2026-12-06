using './main.bicep'
// Copiar a main.local.bicepparam (ignorado por Git). No pegar secretos aquí.
param location = 'swedencentral'
param prefix = 'alimentador'
param jwtKey = readEnvironmentVariable('ALIMENTADOR_JWT_KEY')
param deviceKey = readEnvironmentVariable('ALIMENTADOR_DEVICE_KEY')
param sqlConnectionString = readEnvironmentVariable('ALIMENTADOR_SQL_CONNECTION')
param predictionKey = readEnvironmentVariable('CUSTOM_VISION_PREDICTION_KEY')
param predictionEndpoint = 'https://alimentadorinteligente-prediction.cognitiveservices.azure.com'
param projectId = '28b98f99-1c66-458e-bede-f0d08dbb9a7c'
param publishedName = 'Iteration2'
param emailRecipient = readEnvironmentVariable('ALIMENTADOR_EMAIL')
param latitude = readEnvironmentVariable('ALIMENTADOR_LATITUDE')
param longitude = readEnvironmentVariable('ALIMENTADOR_LONGITUDE')

// Alternativa comprobada para esta suscripción. B1 requiere cuota/capacidad.
param planSku = 'F1'
param planName = 'alimentador-plan-free'
