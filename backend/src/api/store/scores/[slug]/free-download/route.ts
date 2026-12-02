import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Client } from "pg"
import { connectPgClient } from "../../../../../lib/score-db-helper"
import { getScoreMasterPdfBuffer } from "../../../../../lib/score-pdf-loader"

export const AUTHENTICATE = false

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { slug } = req.params
  if (!slug) {
    return res.status(400).json({ message: "Identificador de partitura requerido." })
  }

  let client: Client | null = null
  try {
    client = await connectPgClient()
    const scoreRes = await client.query(
      `SELECT s.id, s.title, s.slug, s.status, s.price_cop, c.status AS composer_status
       FROM score s
       LEFT JOIN composer c ON c.id = s.composer_id
       WHERE (s.slug = $1 OR s.id = $1) AND s.deleted_at IS NULL
       LIMIT 1;`,
      [slug]
    )

    if (scoreRes.rows.length === 0) {
      return res.status(404).json({ message: "Partitura no encontrada." })
    }

    const score = scoreRes.rows[0]

    if (score.status !== "APPROVED" || (score.composer_status && score.composer_status !== "APPROVED")) {
      return res.status(404).json({ message: "Esta partitura no se encuentra disponible en la tienda pública." })
    }

    // Seguridad estricta: solo partituras explícitamente gratuitas ($0 COP)
    if (Number(score.price_cop) !== 0) {
      return res.status(403).json({
        message: "Esta partitura es de pago y requiere compra para su descarga.",
      })
    }

    const masterBuffer = await getScoreMasterPdfBuffer(score.id)
    if (!masterBuffer || masterBuffer.length === 0) {
      return res.status(404).json({
        message: "El archivo PDF maestro de esta partitura no se encuentra disponible temporalmente.",
      })
    }

    const safeTitle = (score.title || "Partitura")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_|_$/g, "")

    res.setHeader("Content-Type", "application/pdf")
    res.setHeader("Content-Disposition", `attachment; filename="PianoColombia_${safeTitle || "Partitura"}.pdf"`)
    res.setHeader("Content-Length", masterBuffer.length.toString())
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate")

    return res.status(200).send(masterBuffer)
  } catch (error: any) {
    console.error("❌ [FREE DOWNLOAD] Error sirviendo PDF gratuito:", error)
    return res.status(500).json({
      message: "Error al descargar el archivo PDF gratuito.",
      error: error.message,
    })
  } finally {
    if (client) await client.end().catch(() => {})
  }
}
