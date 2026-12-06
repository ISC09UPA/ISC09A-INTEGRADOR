targetScope = 'resourceGroup'
param location string = resourceGroup().location
param serverName string = 'alimentador-sql-hzrtgt3jmnf64'
param databaseName string = 'alimentador'
param adminName string = 'alimentadoradmin'
@secure()
param adminPassword string
resource server 'Microsoft.Sql/servers@2023-08-01' = {
  name: serverName
  location: location
  properties: {
    administratorLogin: adminName
    administratorLoginPassword: adminPassword
    version: '12.0'
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Enabled'
  }
}
resource database 'Microsoft.Sql/servers/databases@2023-08-01' = {
  parent: server
  name: databaseName
  location: location
  sku: { name: 'Basic', tier: 'Basic', capacity: 5 }
  properties: {
    maxSizeBytes: 2147483648
    requestedBackupStorageRedundancy: 'Local'
  }
}
output serverHost string = server.properties.fullyQualifiedDomainName
output databaseName string = database.name
