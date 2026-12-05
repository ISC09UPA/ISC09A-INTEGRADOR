// NetInfo es nativo: en las pruebas se usa su mock oficial (siempre en línea)
jest.mock('@react-native-community/netinfo', () => require('@react-native-community/netinfo/jest/netinfo-mock.js'));
// AsyncStorage también es nativo (lo importan las notificaciones, que usa la cola sin conexión)
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
