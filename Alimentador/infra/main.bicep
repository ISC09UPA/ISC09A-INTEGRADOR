targetScope = 'resourceGroup'
param location string = resourceGroup().location
@minLength(3)
@maxLength(11)
param prefix string = 'alimentador'
@secure()
@minLength(32)
param jwtKey string
@secure()
@minLength(32)
param deviceKey string
@secure()
@minLength(1)
param sqlConnectionString string
@secure()
@minLength(1)
param predictionKey string
param predictionEndpoint string
param projectId string
param publishedName string
param emailRecipient string
param latitude string
param longitude string
param deviceId string = 'alimentador-01'
param allowedOrigins array = []
// F1 está disponible en la suscripción educativa usada para las pruebas.
@allowed(['F1', 'B1'])
param planSku string = 'F1'
param planName string = '${prefix}-plan-free'
var suffix = uniqueString(resourceGroup().id)
var corsSettings = [for (origin, i) in allowedOrigins: { name: 'Cors__Origins__${i}', value: origin }]

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: '${prefix}${suffix}'
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowBlobPublicAccess: false
  }
}
resource blobs 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
}
resource container 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'recognitions'
  properties: { publicAccess: 'None' }
}
resource bus 'Microsoft.ServiceBus/namespaces@2024-01-01' = {
  name: '${prefix}-bus-${suffix}'
  location: location
  sku: { name: 'Standard', tier: 'Standard' }
  properties: { minimumTlsVersion: '1.2' }
}
resource queue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  parent: bus
  name: 'feed-commands'
  properties: {
    requiresDuplicateDetection: true
    duplicateDetectionHistoryTimeWindow: 'P1D'
    defaultMessageTimeToLive: 'PT2M'
    deadLetteringOnMessageExpiration: true
    maxDeliveryCount: 5
    lockDuration: 'PT1M'
  }
}
resource sender 'Microsoft.ServiceBus/namespaces/queues/authorizationRules@2024-01-01' = {
  parent: queue
  name: 'backend-send'
  properties: { rights: ['Send'] }
}
resource receiver 'Microsoft.ServiceBus/namespaces/queues/authorizationRules@2024-01-01' = {
  parent: queue
  name: 'device-listen'
  dependsOn: [sender]
  properties: { rights: ['Listen'] }
}
resource eventsQueue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  parent: bus
  name: 'eventos-alimentador'
  properties: {
    defaultMessageTimeToLive: 'P7D'
    maxDeliveryCount: 5
    lockDuration: 'PT1M'
  }
}
resource eventReceiver 'Microsoft.ServiceBus/namespaces/queues/authorizationRules@2024-01-01' = {
  parent: eventsQueue
  name: 'backend-event-listen'
  properties: { rights: ['Listen'] }
}
resource eventSender 'Microsoft.ServiceBus/namespaces/queues/authorizationRules@2024-01-01' = {
  parent: eventsQueue
  name: 'device-event-send'
  dependsOn: [eventReceiver]
  properties: { rights: ['Send'] }
}
resource maps 'Microsoft.Maps/accounts@2023-06-01' = {
  name: '${prefix}-maps-${suffix}'
  location: 'global'
  sku: { name: 'G2' }
  kind: 'Gen2'
  properties: {}
}
resource email 'Microsoft.Communication/emailServices@2023-03-31' = {
  name: '${prefix}-email-${suffix}'
  location: 'global'
  properties: { dataLocation: 'United States' }
}
resource domain 'Microsoft.Communication/emailServices/domains@2023-03-31' = {
  parent: email
  name: 'AzureManagedDomain'
  location: 'global'
  properties: { domainManagement: 'AzureManaged' }
}
resource communication 'Microsoft.Communication/communicationServices@2023-03-31' = {
  name: '${prefix}-comm-${suffix}'
  location: 'global'
  properties: {
    dataLocation: 'United States'
    linkedDomains: [domain.id]
  }
}
resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: planName
  location: location
  kind: 'linux'
  sku: { name: planSku, tier: planSku == 'F1' ? 'Free' : 'Basic', capacity: 1 }
  properties: { reserved: true }
}
resource web 'Microsoft.Web/sites@2023-12-01' = {
  name: '${prefix}-api-${suffix}'
  location: location
  kind: 'app,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'DOTNETCORE|10.0'
      alwaysOn: planSku != 'F1'
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      appSettings: concat([
        { name: 'Jwt__Key', value: jwtKey }
        { name: 'Device__Key', value: deviceKey }
        { name: 'Device__Id', value: deviceId }
        { name: 'ConnectionStrings__DefaultConnection', value: sqlConnectionString }
        { name: 'Recognition__MinimumConfidence', value: '0.90' }
        { name: 'Azure__CustomVision__Endpoint', value: predictionEndpoint }
        { name: 'Azure__CustomVision__PredictionKey', value: predictionKey }
        { name: 'Azure__CustomVision__ProjectId', value: projectId }
        { name: 'Azure__CustomVision__PublishedName', value: publishedName }
        { name: 'Azure__Storage__Container', value: container.name }
        { name: 'Azure__Storage__ConnectionString', value: 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}' }
        { name: 'ServiceBus__CommandsConnectionString', value: sender.listKeys().primaryConnectionString }
        { name: 'ServiceBus__EventsConnectionString', value: eventReceiver.listKeys().primaryConnectionString }
        { name: 'ServiceBus__CommandsQueue', value: queue.name }
        { name: 'ServiceBus__EventsQueue', value: eventsQueue.name }
        { name: 'Azure__Maps__Key', value: maps.listKeys().primaryKey }
        { name: 'Azure__Maps__Latitude', value: latitude }
        { name: 'Azure__Maps__Longitude', value: longitude }
        { name: 'Azure__Email__ConnectionString', value: communication.listKeys().primaryConnectionString }
        { name: 'Azure__Email__Sender', value: 'DoNotReply@${domain.properties.fromSenderDomain}' }
        { name: 'Azure__Email__Recipient', value: emailRecipient }
      ], corsSettings)
    }
  }
}
// Solo salidas públicas. Nunca devolver claves o cadenas de conexión.
output webAppName string = web.name
output apiUrl string = 'https://${web.properties.defaultHostName}'
output serviceBusNamespace string = bus.name
output deviceQueue string = queue.name
output eventsQueueName string = eventsQueue.name
