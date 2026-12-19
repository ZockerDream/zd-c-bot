/** Liest eine Pflichtvariable. Bricht mit klarer Meldung ab, wenn sie fehlt oder noch ein Platzhalter ist. */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value || value.startsWith("<")) {
    throw new Error(`Umgebungsvariable ${name} fehlt oder ist noch ein Platzhalter (.env prüfen).`);
  }
  return value;
}

export function optionalEnv(name: string, fallback: string): string {
  const value = process.env[name]?.trim();
  return value && !value.startsWith("<") ? value : fallback;
}

/** Baut die Datenbank-URL aus den POSTGRES_*-Variablen (DB läuft immer im Compose-Stack, Host `db`). */
export function databaseUrl(): string {
  const user = encodeURIComponent(requireEnv("POSTGRES_USER"));
  const password = encodeURIComponent(requireEnv("POSTGRES_PASSWORD"));
  const db = encodeURIComponent(requireEnv("POSTGRES_DB"));
  const host = optionalEnv("POSTGRES_HOST", "db");
  return `postgres://${user}:${password}@${host}:5432/${db}`;
}
