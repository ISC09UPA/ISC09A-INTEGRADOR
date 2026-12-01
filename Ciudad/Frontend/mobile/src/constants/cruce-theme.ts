/**
 * Paleta de VíaClara (la app del Cruce Inteligente), en claro y oscuro.
 * Verde profundo de marca + luces de semaforo saturadas que se leen igual
 * de bien sobre fondo claro u oscuro. Los textos de color tienen su propia
 * variante ("...Texto") con contraste suficiente para leerse en pequeno.
 */
export const PaletaCruce = {
  light: {
    fondo: '#F1F4F2',
    superficie: '#FFFFFF',
    superficieAlterna: '#E8EEEA',
    borde: '#D9E2DD',
    texto: '#0E2622',
    textoSuave: '#4D625C',
    textoTenue: '#6B7E78',

    marca: '#0F3A33',
    marcaTexto: '#FFFFFF',
    marcaTextoSuave: '#A9C9BF',
    acento: '#1E9E6A',
    acentoTexto: '#13774F',
    acentoFondo: '#DDF3E9',

    peligro: '#D9473F',
    /** fondo rojo con texto blanco encima (botones, corredor activo) */
    peligroSolido: '#C2362F',
    peligroTexto: '#B3322B',
    peligroFondo: '#FBE5E3',
    aviso: '#C98410',
    avisoTexto: '#8F5B00',
    avisoFondo: '#FBEFD8',

    // luces del semaforo
    luzVerde: '#2FD08A',
    luzAmarilla: '#F7B928',
    luzRoja: '#F2564E',
    luzApagada: '#2A3835',
    cajaSemaforo: '#16211F',

    // mapa del cruce
    banqueta: '#DCE4DF',
    asfalto: '#56635F',
    lineaCarril: '#E9C545',
    cebra: '#F4F6F5',
  },
  dark: {
    fondo: '#0A1412',
    superficie: '#121F1C',
    superficieAlterna: '#192B27',
    borde: '#24372F',
    texto: '#E6F0EC',
    textoSuave: '#A3B7B0',
    textoTenue: '#7F948D',

    marca: '#0D2C27',
    marcaTexto: '#F2FAF6',
    marcaTextoSuave: '#8FB5A9',
    acento: '#3AD99A',
    acentoTexto: '#53E0A8',
    acentoFondo: '#143A2D',

    peligro: '#F06A62',
    peligroSolido: '#B83129',
    peligroTexto: '#FF8B84',
    peligroFondo: '#3A1B19',
    aviso: '#F2B33D',
    avisoTexto: '#F6C66B',
    avisoFondo: '#3A2C12',

    luzVerde: '#34D995',
    luzAmarilla: '#F9C23C',
    luzRoja: '#F4635B',
    luzApagada: '#26332F',
    cajaSemaforo: '#070D0C',

    banqueta: '#1C2A26',
    asfalto: '#3B4744',
    lineaCarril: '#C9A93A',
    cebra: '#9AA8A3',
  },
} as const;

export type ColoresCruce = { [K in keyof (typeof PaletaCruce)['light']]: string };

export const Radio = {
  chico: 10,
  medio: 16,
  grande: 22,
  pildora: 999,
} as const;
