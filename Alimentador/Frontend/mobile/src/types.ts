// Tipos que regresa la API (JSON en snake_case)

export type User = { id: number; name: string; email: string };

export type AuthResponse = { token: string; user: User };

export type Pet = {
  id: number;
  name: string;
  species: string;
  breed: string | null;
  sex: string | null;
  birth_date: string | null;
  weight_kg: number | null;
  food_type: string | null;
  daily_goal_g: number;
  portion_g: number;
  habitat: string | null;
  notes: string | null;
  created_at: string;
};

export type PetInput = {
  name: string;
  species: string;
  breed: string;
  sex: string;
  birth_date: string | null;
  weight_kg: number | null;
  food_type: string;
  daily_goal_g: number;
  portion_g: number;
  habitat: string;
  notes: string;
};

export type FeedingSource = 'auto' | 'manual';

export type Feeding = { id: number; amount_g: number; source: FeedingSource; created_at: string };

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
