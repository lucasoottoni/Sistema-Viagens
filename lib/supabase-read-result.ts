/**
 * Stable result shape for Supabase reads whose select expression is composed
 * dynamically (for example, when optional columns vary by schema version).
 */
export type SupabaseReadError = {
  code?: string;
  message: string;
  details?: string;
  hint?: string;
};

export type SupabaseReadResult<Row> = {
  data: Row[] | null;
  error: SupabaseReadError | null;
};
