import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Client } from "pg"
import { ensureScoreSchema } from "../../../lib/score-db-helper"

export const AUTHENTICATE = false

function getPgClient() {
  return new Client({
    connectionString:
      process.env.DATABASE_URL ||
      "postgres://postgres:Colombia-93@localhost:5432/piano_colombia_db",
  })
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate")
  const client = getPgClient()
  try {
    await client.connect()
    await ensureScoreSchema(client)

    const { status, limit = 200, offset = 0 } = req.query as Record<string, any>
    const whereClauses: string[] = ["s.deleted_at IS NULL"]
    const params: any[] = []

    if (status && status !== "ALL" && status !== "all") {
      params.push(String(status).toUpperCase())
      whereClauses.push(`s.status = $${params.length}`)
    }

    const whereSql = whereClauses.join(" AND ")
    const countRes = await client.query(
      `SELECT COUNT(*)::int AS total FROM score s WHERE ${whereSql};`,
      params
    )
    const count = countRes.rows[0]?.total || 0

    const limitVal = Math.min(Math.max(1, Number(limit) || 200), 500)
    const offsetVal = Math.max(0, Number(offset) || 0)
    const queryParams = [...params, limitVal, offsetVal]

    const result = await client.query(
      `SELECT
         s.*,
         c.id AS comp_id,
         c.first_name AS comp_first_name,
         c.last_name AS comp_last_name,
         c.artistic_name AS comp_artistic_name,
         c.email AS comp_email
       FROM score s
       LEFT JOIN composer c ON s.composer_id = c.id
       WHERE ${whereSql}
       ORDER BY s.created_at DESC
       LIMIT $${queryParams.length - 1}
       OFFSET $${queryParams.length};`,
      queryParams
    )

    const enriched = result.rows.map((row: any) => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      composer_id: row.composer_id,
      genre: row.genre,
      difficulty: row.difficulty,
      description_es: row.description_es,
      description_en: row.description_en,
      pages_count: Number(row.pages_count) || 1,
      tonality: row.tonality,
      instrumentation: row.instrumentation,
      price_cop: Number(row.price_cop) || 0,
      price_usd: Number(row.price_usd) || 0,
      status: row.status,
      rejection_notes: row.rejection_notes,
      unpublish_reason: row.unpublish_reason,
      unpublished_at: row.unpublished_at,
      unpublished_by: row.unpublished_by,
      original_pdf_url: row.original_pdf_url,
      preview_pdf_url: row.preview_pdf_url,
      preview_images: Array.isArray(row.preview_images) ? row.preview_images : [],
      audio_sample_url: row.audio_sample_url,
      is_featured: Boolean(row.is_featured),
      createdAt: row.created_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      composer: row.comp_id
        ? {
            id: row.comp_id,
            artistic_name: row.comp_artistic_name,
            full_name: `${row.comp_first_name || ""} ${row.comp_last_name || ""}`.trim(),
            email: row.comp_email,
          }
        : null,
    }))

    return res.status(200).json({
      scores: enriched,
      count,
    })
  } catch (error: any) {
    console.error("❌ [GET /admin/scores] Error:", error.message)
    return res.status(500).json({
      message: "Error fetching admin scores",
      error: error.message,
    })
  } finally {
    await client.end().catch(() => {})
  }
}
