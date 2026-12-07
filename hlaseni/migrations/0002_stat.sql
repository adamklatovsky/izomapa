-- anonymní souhrnná statistika (functions/api/stat.js): jedna dávka součtů z návštěvy, bez ID a IP
CREATE TABLE IF NOT EXISTS stat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,          -- YYYY-MM-DD (UTC)
  data TEXT NOT NULL          -- JSON {typ: {klíč: počet}}
);
CREATE INDEX IF NOT EXISTS stat_day ON stat(day);
