// La app usa Azure por defecto en cualquier computadora.
// EXPO_PUBLIC_API_URL permite elegir otro backend durante desarrollo.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://alimentador-api-hzrtgt3jmnf64.azurewebsites.net').replace(/\/$/, '');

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
