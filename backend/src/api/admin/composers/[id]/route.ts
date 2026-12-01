import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Client } from "pg"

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
    console.warn("⚠️ [ADMIN COMPOSER EDIT] Auto-traducción omitida:", err.message)
  }
  return null
}

/**
 * Permite al administrador realizar correcciones editoriales / ortográficas
 * en los textos del perfil de un compositor (nombre artístico, nombres, región, biografía ES/EN)
 * SIN alterar su estado de moderación ni reiniciar el flujo de aprobación.
 */
async function handleEditorialUpdate(req: MedusaRequest, res: MedusaResponse) {
  const { id } = req.params
  const body = (req.body as Record<string, any>) || {}

  const client = getPgClient()
  try {
    await client.connect()

    const existingRes = await client.query(
      "SELECT * FROM composer WHERE id = $1 LIMIT 1;",
      [id]
    )
    if (existingRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Compositor no encontrado.",
      })
    }

    const existing = existingRes.rows[0]
    const updates: string[] = []
    const values: any[] = []

    const pushField = (column: string, value: any) => {
      values.push(value)
      updates.push(`${column} = $${values.length}`)
    }

    if (body.first_name !== undefined) {
      const val = String(body.first_name).trim()
      if (val) pushField("first_name", val)
    }
    if (body.last_name !== undefined) {
      const val = String(body.last_name).trim()
      if (val) pushField("last_name", val)
    }
    if (body.artistic_name !== undefined) {
      const val = String(body.artistic_name).trim()
      pushField("artistic_name", val || null)
    }
    if (body.region !== undefined) {
      const val = String(body.region).trim()
      pushField("region", val || null)
    }

    let finalBioEs: string | null | undefined = undefined
    if (body.bio_es !== undefined) {
      const trimmed = typeof body.bio_es === "string" ? body.bio_es.trim() : ""
      finalBioEs = trimmed || null
      pushField("bio_es", finalBioEs)
    }

    if (body.auto_translate_en === true && finalBioEs) {
      const translated = await autoTranslateEsToEn(finalBioEs)
      pushField("bio_en", translated || body.bio_en || existing.bio_en || null)
    } else if (body.bio_en !== undefined) {
      const trimmedEn = typeof body.bio_en === "string" ? body.bio_en.trim() : ""
      if (!trimmedEn && finalBioEs && body.auto_translate_en !== false) {
        const translated = await autoTranslateEsToEn(finalBioEs)
        pushField("bio_en", translated || null)
      } else {
        pushField("bio_en", trimmedEn || null)
      }
    } else if (finalBioEs === null) {
      pushField("bio_en", null)
    }

    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No se enviaron campos de texto para actualizar.",
      })
    }

    updates.push("updated_at = NOW()")
    values.push(id)

    const updateRes = await client.query(
      `UPDATE composer SET ${updates.join(", ")} WHERE id = $${values.length} RETURNING *;`,
      values
    )

    return res.status(200).json({
      success: true,
      composer: updateRes.rows[0],
      message: "Textos del perfil del compositor actualizados correctamente sin alterar su estado.",
    })
  } catch (error: any) {
    console.error("❌ [ADMIN COMPOSER EDIT] Error actualizando compositor:", error.message)
    return res.status(500).json({
      success: false,
      message: "Error al guardar los cambios editoriales del compositor.",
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
