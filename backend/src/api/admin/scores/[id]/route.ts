import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Client } from "pg"
import { ensureScoreSchema } from "../../../../lib/score-db-helper"

export const AUTHENTICATE = false

function getPgClient() {
  return new Client({
    connectionString:
      process.env.DATABASE_URL ||
      "postgres://postgres:Colombia-93@localhost:5432/piano_colombia_db",
  })
}

async function autoTranslateEsToEn(text: string): Promise<string | null> {
  if (!text.trim()) return null
  try {
    const transUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=${encodeURIComponent(text)}`
    const transRes = await fetch(transUrl)
    if (transRes.ok) {
      const transJson: any = await transRes.json()
      if (Array.isArray(transJson) && Array.isArray(transJson[0])) {
        return transJson[0].map((s: any) => s[0]).join("")
      }
    }
  } catch (err: any) {
    console.warn("⚠️ [ADMIN SCORE EDIT] Auto-traducción omitida:", err.message)
  }
  return null
}

/**
 * Permite al administrador realizar correcciones editoriales / ortográficas
 * en los textos de una partitura (título, reseña musicológica ES/EN, instrumentación, tonalidad)
 * SIN alterar su estado actual ni devolverla a cola de moderación.
 */
async function handleEditorialUpdate(req: MedusaRequest, res: MedusaResponse) {
  const { id } = req.params
  const body = (req.body as Record<string, any>) || {}

  const client = getPgClient()
  try {
    await client.connect()
    await ensureScoreSchema(client)

    const existingRes = await client.query(
      "SELECT * FROM score WHERE id = $1 OR slug = $1 LIMIT 1;",
      [id]
    )
    if (existingRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Partitura no encontrada.",
      })
    }

    const existing = existingRes.rows[0]
    const updates: string[] = []
    const values: any[] = []

    const pushField = (column: string, value: any) => {
      values.push(value)
      updates.push(`${column} = $${values.length}`)
    }

    if (body.title !== undefined) {
      const val = String(body.title).trim()
      if (!val) {
        return res.status(400).json({
          success: false,
          message: "El título de la obra no puede quedar vacío.",
        })
      }
      pushField("title", val)
    }

    if (body.instrumentation !== undefined) {
      const val = typeof body.instrumentation === "string" ? body.instrumentation.trim() : ""
      pushField("instrumentation", val || null)
    }

    if (body.tonality !== undefined) {
      const val = typeof body.tonality === "string" ? body.tonality.trim() : ""
      pushField("tonality", val || null)
    }

    let finalDescEs: string | null | undefined = undefined
    if (body.description_es !== undefined || body.description !== undefined) {
      const rawDesc = body.description_es !== undefined ? body.description_es : body.description
      const trimmed = typeof rawDesc === "string" ? rawDesc.trim() : ""
      finalDescEs = trimmed || null
      pushField("description_es", finalDescEs)
    }

    if (body.auto_translate_en === true && finalDescEs) {
      const translated = await autoTranslateEsToEn(finalDescEs)
      pushField("description_en", translated || body.description_en || existing.description_en || null)
    } else if (body.description_en !== undefined) {
      const trimmedEn = typeof body.description_en === "string" ? body.description_en.trim() : ""
      if (!trimmedEn && finalDescEs && body.auto_translate_en !== false) {
        const translated = await autoTranslateEsToEn(finalDescEs)
        pushField("description_en", translated || null)
      } else {
        pushField("description_en", trimmedEn || null)
      }
    } else if (finalDescEs === null) {
      pushField("description_en", null)
    }

    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No se enviaron campos de texto para actualizar.",
      })
    }

    updates.push("updated_at = NOW()")
    values.push(existing.id)

    const updateRes = await client.query(
      `UPDATE score SET ${updates.join(", ")} WHERE id = $${values.length} RETURNING *;`,
      values
    )

    return res.status(200).json({
      success: true,
      score: updateRes.rows[0],
      message: "Textos de la partitura actualizados correctamente sin alterar su estado.",
    })
  } catch (error: any) {
    console.error("❌ [ADMIN SCORE EDIT] Error actualizando partitura:", error.message)
    return res.status(500).json({
      success: false,
      message: "Error al guardar las correcciones editoriales de la partitura.",
      error: error.message,
    })
  } finally {
    await client.end().catch(() => {})
  }
}

export async function PATCH(req: MedusaRequest, res: MedusaResponse) {
  return handleEditorialUpdate(req, res)
}

export async function PUT(req: MedusaRequest, res: MedusaResponse) {
  return handleEditorialUpdate(req, res)
}
