import { Client } from "pg"

let schemaEnsured = false
let schemaEnsuringPromise: Promise<void> | null = null

function getScorePgClient() {
  return new Client({
    connectionString:
      process.env.DATABASE_URL ||
      "postgres://postgres:Colombia-93@localhost:5432/piano_colombia_db",
  })
}

/**
 * Ejecuta ensureScoreSchema una sola vez en el ciclo de vida del servidor
 * gestionando su propia conexión temporal de PostgreSQL.
 */
export async function ensureScoreSchemaOnce(): Promise<void> {
  if (schemaEnsured) return
  if (schemaEnsuringPromise) return schemaEnsuringPromise

  schemaEnsuringPromise = (async () => {
    const client = getScorePgClient()
    try {
      await client.connect()
      await ensureScoreSchema(client)
    } catch (err: any) {
      console.warn("⚠️ [ensureScoreSchemaOnce]:", err.message)
    } finally {
      await client.end().catch(() => {})
      schemaEnsuringPromise = null
    }
  })()

  return schemaEnsuringPromise
}

/**
 * Asegura de forma idempotente que las columnas y restricciones requeridas
 * para el ciclo de vida de la partitura (incluyendo despublicación/archivo)
 * existan en la base de datos PostgreSQL.
 */
export async function ensureScoreSchema(client: Client): Promise<void> {
  if (schemaEnsured) return

  try {
    await client.query(`
      ALTER TABLE score ADD COLUMN IF NOT EXISTS instrumentation text;
      ALTER TABLE score ADD COLUMN IF NOT EXISTS terms_accepted boolean DEFAULT false;
      ALTER TABLE score ADD COLUMN IF NOT EXISTS unpublish_reason text;
      ALTER TABLE score ADD COLUMN IF NOT EXISTS unpublished_at timestamptz;
      ALTER TABLE score ADD COLUMN IF NOT EXISTS unpublished_by text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS birth_date text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS death_date text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS terms_accepted boolean DEFAULT false;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS commission_percentage numeric;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS commission_fixed_cop numeric;
      
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'score_status_check'
        ) THEN
          ALTER TABLE score DROP CONSTRAINT score_status_check;
        END IF;
      END $$;

      ALTER TABLE score ADD CONSTRAINT score_status_check 
        CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED'));
    `)
    schemaEnsured = true
    console.log("✅ [Score Schema] Columnas y restricciones de Score verificadas con éxito.")
  } catch (err: any) {
    console.warn("⚠️ [ensureScoreSchema] Advertencia al verificar esquema de Score:", err.message)
  }
}

/**
 * Consulta el conteo de ventas o descargas otorgadas para una partitura específica.
 */
export async function countScoreSales(client: Client, scoreId: string): Promise<number> {
  try {
    const res = await client.query(
      "SELECT count(*)::int as count FROM customer_download WHERE score_id = $1;",
      [scoreId]
    )
    return res.rows[0]?.count || 0
  } catch (err: any) {
    console.warn("⚠️ [countScoreSales] Error al consultar ventas de la partitura:", err.message)
    return 0
  }
}
