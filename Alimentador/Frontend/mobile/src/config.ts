// URL de la API .NET (sin "/" al final).
// - Desplegada en Azure App Service: https://TU-API.azurewebsites.net
// - Pruebas locales: la IP de tu PC en la red, NO "localhost" -> http://192.168.1.50:5000
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://127.0.0.1:5080').replace(/\/$/, '');

export const colors = {
  primary: '#E8833A',
  primaryDark: '#C96A25',
  bg: '#FFF8F1',
  card: '#FFFFFF',
  text: '#2B2B2B',
  muted: '#7A7A7A',
  border: '#EADFD3',
  success: '#3C9D5D',
  danger: '#C94040',
  auto: '#4A7BD0',
};
