// Tipos que regresa la API (JSON en snake_case)

export type User = { id: number; name: string; email: string };

export type AuthResponse = { token: string; user: User };

// Especies que reconoce la cámara de la Raspberry (Custom Vision)
export type Species = 'perro' | 'gato' | 'conejo';

export type Pet = {
  id: number;
  name: string;
  species: Species;
  breed: string | null;
  sex: string | null;
  birth_date: string | null;
  weight_kg: number | null;
  food_type: string | null;
  daily_goal_g: number;
  habitat: string | null;
  notes: string | null;
  created_at: string;
};

export type PetInput = {
  name: string;
  species: Species;
  breed: string;
  sex: string;
  birth_date: string | null;
  weight_kg: number | null;
  food_type: string;
  daily_goal_g: number;
  habitat: string;
  notes: string;
};

export type FeedingSource = 'auto' | 'manual';

// Resultado de cada ciclo, tal como lo manda alimentador_inteligente.py
export type FeedingResult =
  | 'PRUEBA_SIN_DISPENSAR'

  | 'DISPENSADO'
  | 'PLATO_LLENO'
  | 'DEPOSITO_BAJO'
  | 'SIN_LECTURA_PLATO'
  | 'SIN_IDENTIFICACION'
  | 'ERROR_CAMARA'
  | 'ERROR_IDENTIFICACION';

export type DepositLevel = 'LLENO' | 'MEDIO' | 'BAJO' | 'VACIO';

export type Feeding = {
  id: number;
  pet_id: number | null;
  evento: FeedingResult;
  amount_g: number | null; // peso del plato después - antes
  source: FeedingSource;
  especie: string | null; // PERRO, GATO, CONEJO
  confianza: number | null;
  nivel_deposito: DepositLevel | null;
  deposito_pct: number | null;
  peso_plato_antes_g: number | null;
  peso_plato_despues_g: number | null;
  imagen_url: string | null;
  created_at: string;
};

export type ManualFeedResponse = { comando_id: string; mensaje: string };

export type PetStats = {
  today: { total: number; count: number; goal: number };
  last7: { day: string; total: number }[];
  overall: {
    total_g: number;
    count: number;
    auto: number;
    manual: number;
    avg_per_day: number;
    last_feeding: string | null;
  };
};

export type Device = {
  id: string; // DEVICE_ID del .env de la Raspberry
  nivel_deposito: DepositLevel | null;
  deposito_pct: number | null;
  peso_plato_g: number | null;
  alerta: boolean;
  last_seen_at: string | null;
  created_at: string;
};

export type LevelChange = {
  id: number;
  nivel: DepositLevel;
  nivel_anterior: DepositLevel | null;
  alerta: boolean;
  deposito_pct: number | null;
  created_at: string;
};

export type Recognition = {
  id: string;
  created_at: string;
  pet: string | null;
  confidence: number;
  matches: number;
  total_images: number;
  predictions: { tag_name: string; probability: number }[][];
};
