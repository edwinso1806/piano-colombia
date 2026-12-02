import { Client } from "pg"

let schemaEnsured = false
let schemaEnsuringPromise: Promise<void> | null = null

/**
 * Crea y conecta un cliente PostgreSQL compatible tanto con entornos locales
 * como con producción en la nube (SSL auto-firmado como en medusa-config.ts).
 */
export async function connectPgClient(): Promise<Client> {
  const connectionString =
    process.env.DATABASE_URL ||
    "postgres://postgres:Colombia-93@localhost:5432/piano_colombia_db"

  const isLocal =
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1") ||
    connectionString.includes("sslmode=disable")

  const preferSsl = process.env.NODE_ENV === "production" && !isLocal

  const primaryClient = new Client({
    connectionString,
    ...(preferSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  })

  try {
    await primaryClient.connect()
    return primaryClient
  } catch (err: any) {
    await primaryClient.end().catch(() => {})
    const msg = String(err?.message || "").toLowerCase()
    const shouldRetryOppositeSsl =
      msg.includes("ssl") ||
      msg.includes("pg_hba") ||
      msg.includes("certificate") ||
      msg.includes("encryption")

    if (shouldRetryOppositeSsl) {
      const fallbackClient = new Client({
        connectionString,
        ...(preferSsl ? {} : { ssl: { rejectUnauthorized: false } }),
      })
      await fallbackClient.connect()
      return fallbackClient
    }
    throw err
  }
}

/**
 * Ejecuta ensureScoreSchema una sola vez en el ciclo de vida del servidor
 * gestionando su propia conexión temporal de PostgreSQL.
 */
export async function ensureScoreSchemaOnce(): Promise<void> {
  if (schemaEnsured) return
  if (schemaEnsuringPromise) return schemaEnsuringPromise

  schemaEnsuringPromise = (async () => {
    let client: Client | null = null
    try {
      client = await connectPgClient()
      await ensureScoreSchema(client)
    } catch (err: any) {
      console.warn("⚠️ [ensureScoreSchemaOnce]:", err.message)
    } finally {
      if (client) await client.end().catch(() => {})
      schemaEnsuringPromise = null
    }
  })()

  return schemaEnsuringPromise
}

/**
 * Asegura de forma idempotente que las columnas y restricciones requeridas
 * para el ciclo de vida de la partitura y el compositor existan en PostgreSQL.
 */
export async function ensureScoreSchema(client: Client): Promise<void> {
  if (schemaEnsured) return

  let columnsOk = true

  try {
    await client.query(`
      ALTER TABLE score ADD COLUMN IF NOT EXISTS instrumentation text;
      ALTER TABLE score ADD COLUMN IF NOT EXISTS terms_accepted boolean DEFAULT false;
      ALTER TABLE score ADD COLUMN IF NOT EXISTS unpublish_reason text;
      ALTER TABLE score ADD COLUMN IF NOT EXISTS unpublished_at timestamptz;
      ALTER TABLE score ADD COLUMN IF NOT EXISTS unpublished_by text;
    `)
  } catch (err: any) {
    columnsOk = false
    console.warn("⚠️ [ensureScoreSchema] Advertencia en columnas de score:", err.message)
  }

  try {
    await client.query(`
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS birth_date text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS death_date text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS terms_accepted boolean DEFAULT false;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS commission_percentage numeric;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS commission_fixed_cop numeric;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS deactivation_reason_code text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS deactivation_reason_label text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS deactivation_reason_detail text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS deactivated_by text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS deactivated_by_email text;
    `)
  } catch (err: any) {
    columnsOk = false
    console.warn("⚠️ [ensureScoreSchema] Advertencia en columnas de composer:", err.message)
  }

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS composer_deactivation_log (
        id text PRIMARY KEY,
        composer_id text NOT NULL,
        composer_name text,
        composer_email text,
        reason_code text NOT NULL,
        reason_label text NOT NULL,
        reason_detail text,
        deactivated_by text NOT NULL,
        deactivated_by_email text,
        scores_archived_count integer DEFAULT 0,
        purchased_licenses_preserved integer DEFAULT 0,
        created_at timestamptz DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_composer_deactivation_log_reason ON composer_deactivation_log(reason_code);
      CREATE INDEX IF NOT EXISTS idx_composer_deactivation_log_composer ON composer_deactivation_log(composer_id);
    `)
  } catch (err: any) {
    console.warn("⚠️ [ensureScoreSchema] Advertencia creando tabla composer_deactivation_log:", err.message)
  }

  try {
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'composer_status_check'
        ) THEN
          ALTER TABLE composer DROP CONSTRAINT composer_status_check;
        END IF;
      END $$;

      ALTER TABLE composer ADD CONSTRAINT composer_status_check
        CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SUSPENDED', 'BLOCKED', 'DEACTIVATED'));
    `)
  } catch (err: any) {
    console.warn("⚠️ [ensureScoreSchema] Advertencia en constraint composer_status_check:", err.message)
  }

  try {
    await client.query(`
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
  } catch (err: any) {
    console.warn("⚠️ [ensureScoreSchema] Advertencia en constraint score_status_check:", err.message)
  }

  if (columnsOk) {
    schemaEnsured = true
    console.log("✅ [Score Schema] Columnas y restricciones de Score y Composer verificadas con éxito.")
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

/**
 * Consulta el total de licencias/descargas compradas para todas las partituras de un compositor.
 */
export async function countComposerPurchasedLicenses(client: Client, composerId: string): Promise<number> {
  try {
    const res = await client.query(
      `SELECT count(*)::int AS count
       FROM customer_download d
       JOIN score s ON s.id = d.score_id
       WHERE s.composer_id = $1;`,
      [composerId]
    )
    return res.rows[0]?.count || 0
  } catch (err: any) {
    console.warn("⚠️ [countComposerPurchasedLicenses] Error al consultar licencias compradas:", err.message)
    return 0
  }
}
