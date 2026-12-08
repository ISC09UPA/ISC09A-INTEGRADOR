import type { EscaneoPlanta } from '../types';

// Ficha de cultivo de cada etiqueta del proyecto de Custom Vision "especies" (28 etiquetas,
// leídas del proyecto de entrenamiento CVInvernadero). Valores orientativos para maceta en invernadero.

export interface FichaEspecie {
  nombreCientifico: string;
  condicionesOptimas: NonNullable<EscaneoPlanta['condicionesOptimas']>;
  perfilAgronomico: string;
}

function ficha(
  nombreCientifico: string,
  humedadSustrato: string,
  temperatura: string,
  fotoperiodo: string,
  riegoSugerido: string,
  perfilAgronomico: string,
): FichaEspecie {
  return {
    nombreCientifico,
    condicionesOptimas: { humedadSustrato, temperatura, fotoperiodo, riegoSugerido },
    perfilAgronomico,
  };
}

/** Clave sin mayúsculas, acentos ni espacios repetidos ("Árbol  Paraguas" → "arbol paraguas"). */
export function normalizarEspecie(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const FICHAS: Record<string, FichaEspecie> = {
  Lavanda: ficha(
    'Lavandula angustifolia Mill.', '20% - 40%', '15°C - 25°C', '6 - 8h Sol directo', '150 mL cada 7 días',
    'Arbusto aromático mediterráneo. Sustrato arenoso con buen drenaje; dejar secar entre riegos, el encharcamiento pudre la raíz.',
  ),
  Lechuga: ficha(
    'Lactuca sativa L.', '60% - 80%', '15°C - 20°C', '4 - 6h Luz directa', '200 mL cada 2 días',
    'Hortaliza de hoja de ciclo corto. Requiere humedad constante; con calor arriba de 24°C se espiga y amarga.',
  ),
  Helecho: ficha(
    'Nephrolepis exaltata (L.) Schott', '60% - 80%', '18°C - 24°C', 'Luz indirecta brillante', '200 mL cada 3 días',
    'Helecho de interior que pide sustrato siempre húmedo y ambiente húmedo. El sol directo quema las frondas.',
  ),
  'Sedum dorado': ficha(
    'Sedum adolphii Raym.-Hamet', '10% - 30%', '15°C - 28°C', '6h Sol directo', '80 mL cada 12 días',
    'Suculenta mexicana de hojas carnosas que se tiñen de dorado al sol. Riego solo con el sustrato seco.',
  ),
  Purpurina: ficha(
    'Tradescantia pallida (Rose) D.R.Hunt', '30% - 50%', '18°C - 28°C', '4 - 6h Sol directo', '150 mL cada 5 días',
    'Rastrera de follaje morado intenso con buena luz. Tolera sequía corta; se propaga fácil por esqueje.',
  ),
  'Sedum de Palmer': ficha(
    'Sedum palmeri S.Watson', '10% - 30%', '10°C - 25°C', '4 - 6h Sol directo', '80 mL cada 12 días',
    'Suculenta mexicana en roseta, florece amarillo a finales de invierno. Sustrato mineral y riego escaso.',
  ),
  Peperomia: ficha(
    'Peperomia obtusifolia (L.) A.Dietr.', '30% - 50%', '18°C - 26°C', 'Luz indirecta brillante', '100 mL cada 7 días',
    'Planta de interior de hoja semisuculenta. Dejar secar la capa superior; el exceso de agua pudre el tallo.',
  ),
  Calabacita: ficha(
    'Cucurbita pepo L.', '60% - 75%', '18°C - 30°C', '6 - 8h Sol directo', '500 mL cada 2 días',
    'Hortaliza de crecimiento rápido y alta demanda hídrica. Regar al pie, sin mojar hojas, para evitar oídio.',
  ),
  Acalifa: ficha(
    'Acalypha wilkesiana Müll.Arg.', '50% - 70%', '18°C - 30°C', '4 - 6h Sol directo', '250 mL cada 3 días',
    'Arbusto tropical de follaje cobrizo; el color se intensifica con sol. Sensible a heladas y a la sequía.',
  ),
  'Clavel de moro': ficha(
    'Tagetes patula L.', '40% - 60%', '18°C - 28°C', '6h Sol directo', '150 mL cada 3 días',
    'Flor anual compacta, repelente natural de plagas en huerto. Retirar flores secas para prolongar la floración.',
  ),
  Matali: ficha(
    'Tradescantia zebrina Bosse', '40% - 60%', '18°C - 27°C', 'Luz indirecta brillante', '150 mL cada 5 días',
    'Rastrera de hojas rayadas plata y morado. Con poca luz pierde el color; regar cuando la superficie esté seca.',
  ),
  Nandina: ficha(
    'Nandina domestica Thunb.', '40% - 60%', '10°C - 25°C', '4 - 6h Sol o semisombra', '300 mL cada 5 días',
    'Arbusto ornamental de follaje que enrojece con el frío. Bayas tóxicas para mascotas.',
  ),
  'Trébol blanco': ficha(
    'Trifolium repens L.', '50% - 70%', '15°C - 25°C', '6h Sol directo', '150 mL cada 3 días',
    'Leguminosa rastrera que fija nitrógeno; útil como cubierta viva. Prefiere suelo fresco y húmedo.',
  ),
  Cheflera: ficha(
    'Schefflera arboricola (Hayata) Merr.', '40% - 60%', '18°C - 27°C', 'Luz indirecta brillante', '250 mL cada 7 días',
    'Arbusto de interior resistente. Dejar secar 2-3 cm de sustrato entre riegos; pierde hojas con encharcamiento.',
  ),
  'Pasto de fuente': ficha(
    'Cenchrus setaceus (Forssk.) Morrone', '30% - 50%', '18°C - 32°C', '6 - 8h Sol directo', '250 mL cada 5 días',
    'Gramínea ornamental muy resistente a la sequía. Especie invasora: cortar las espigas antes de que suelten semilla.',
  ),
  'Calabaza de Castilla': ficha(
    'Cucurbita moschata Duchesne', '60% - 75%', '20°C - 32°C', '8h Sol directo', '700 mL cada 2 días',
    'Calabaza de guía de ciclo largo y gran follaje. Necesita espacio, riego profundo y sustrato rico en materia orgánica.',
  ),
  Burrito: ficha(
    'Sedum morganianum E.Walther', '10% - 30%', '15°C - 27°C', '4 - 6h Luz brillante', '80 mL cada 12 días',
    'Suculenta colgante de hojas frágiles. Riego escaso y maceta con drenaje; evitar moverla para no desprender hojas.',
  ),
  Casuarina: ficha(
    'Casuarina equisetifolia L.', '30% - 50%', '18°C - 35°C', '8h Sol directo', '500 mL cada 7 días',
    'Árbol de crecimiento rápido, tolera suelos pobres, salinos y viento. En maceta requiere poda de formación.',
  ),
  'Calabaza grande': ficha(
    'Cucurbita maxima Duchesne', '60% - 75%', '18°C - 30°C', '8h Sol directo', '800 mL cada 2 días',
    'Calabaza de fruto grande y alta demanda de agua y nutrientes. Riego constante al pie durante la fructificación.',
  ),
  'Maguey morado': ficha(
    'Tradescantia spathacea Sw.', '30% - 50%', '18°C - 30°C', '4 - 6h Sol filtrado', '150 mL cada 5 días',
    'Planta de roseta con envés morado, tolera sequía y calor. Su savia puede irritar la piel.',
  ),
  'Vara de San José': ficha(
    'Alcea rosea L.', '40% - 60%', '15°C - 25°C', '6 - 8h Sol directo', '400 mL cada 4 días',
    'Bienal de vara floral alta; necesita tutor. Regar al pie para evitar la roya en las hojas.',
  ),
  'Caléndula': ficha(
    'Calendula officinalis L.', '40% - 60%', '15°C - 24°C', '6h Sol directo', '150 mL cada 3 días',
    'Flor anual medicinal y comestible. Prefiere clima templado; con calor intenso deja de florecer.',
  ),
  Anturio: ficha(
    'Anthurium andraeanum Linden ex André', '50% - 70%', '20°C - 28°C', 'Luz indirecta brillante', '200 mL cada 5 días',
    'Epífita tropical de espata roja. Sustrato aireado (corteza), humedad ambiental alta y sin sol directo.',
  ),
  Cempasuchil: ficha(
    'Tagetes erecta L.', '40% - 60%', '18°C - 30°C', '6 - 8h Sol directo', '200 mL cada 3 días',
    'Flor nativa de México de floración otoñal. Resistente; evitar exceso de agua que favorece hongos en el tallo.',
  ),
  'Arbol paraguas': ficha(
    'Schefflera actinophylla (Endl.) Harms', '40% - 60%', '18°C - 27°C', 'Luz indirecta brillante', '400 mL cada 7 días',
    'Árbol tropical de hojas palmeadas grandes. Riego moderado y buena luz; las corrientes frías provocan caída de hojas.',
  ),
  Piracanto: ficha(
    'Pyracantha coccinea M.Roem.', '30% - 50%', '5°C - 25°C', '6h Sol directo', '400 mL cada 5 días',
    'Arbusto espinoso de bayas rojas o naranjas. Muy rústico; tolera frío y sequía una vez establecido.',
  ),
  'Planta cebra': ficha(
    'Aphelandra squarrosa Nees', '60% - 75%', '18°C - 27°C', 'Luz indirecta brillante', '200 mL cada 4 días',
    'Planta de interior de hojas con nervaduras blancas. Sustrato siempre húmedo y ambiente húmedo; sensible al frío.',
  ),
  Zamioculca: ficha(
    'Zamioculcas zamiifolia (Lodd.) Engl.', '20% - 40%', '18°C - 26°C', 'Luz indirecta (tolera poca luz)', '150 mL cada 14 días',
    'Planta de interior con rizomas que almacenan agua. Muy tolerante a la sequía; el exceso de riego es su principal riesgo.',
  ),
};

const POR_CLAVE = new Map(Object.entries(FICHAS).map(([nombre, f]) => [normalizarEspecie(nombre), f]));

/** Ficha de la especie que devolvió Custom Vision (sin importar mayúsculas ni acentos); undefined si no hay. */
export function buscarFichaEspecie(especie: string | null | undefined): FichaEspecie | undefined {
  return especie ? POR_CLAVE.get(normalizarEspecie(especie)) : undefined;
}
