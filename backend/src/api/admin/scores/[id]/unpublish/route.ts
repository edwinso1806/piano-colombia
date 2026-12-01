import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SCORE_MODULE } from "../../../../../modules/score"
import { COMPOSER_MODULE } from "../../../../../modules/composer"
import { Client } from "pg"
import { ensureScoreSchema, countScoreSales } from "../../../../../lib/score-db-helper"
import {
  sendEmail,
  generateScoreUnpublishedByAdminNotificationHTML,
  EMAIL_SUBJECTS,
  STOREFRONT_URL,
  extractLanguage,
} from "../../../../../lib/resend-mailer"

export const AUTHENTICATE = false

function getPgClient() {
  return new Client({
    connectionString:
      process.env.DATABASE_URL ||
      "postgres://postgres:Colombia-93@localhost:5432/piano_colombia_db",
  })
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { id } = req.params
  const { reason } = (req.body as { reason?: string }) || {}
  const unpublishReason =
    reason?.trim() || "Retirada de la tienda por decisión de la administración editorial."

  let existingScore: any = null
  let composerData: any = null
  let updatedScore: any = null
  let salesCount = 0
  let emailDispatched = false
  let recipientEmail = ""

  const client = getPgClient()
  try {
    await client.connect()
    await ensureScoreSchema(client)

    // 1. Obtener partitura en PostgreSQL
    const sRes = await client.query(
      "SELECT * FROM score WHERE id = $1 OR slug = $1 LIMIT 1;",
      [id]
    )
    if (sRes.rows.length > 0) {
      existingScore = sRes.rows[0]
    }

    if (!existingScore) {
      return res.status(404).json({
        success: false,
        message: `Partitura con identificador "${id}" no encontrada.`,
      })
    }

    // 2. Conteo de ventas/descargas previas para evaluar impacto
    salesCount = await countScoreSales(client, existingScore.id)

    // 3. Obtener datos del compositor
    if (existingScore.composer_id) {
      const cRes = await client.query(
        "SELECT id, first_name, last_name, artistic_name, email, preferred_language FROM composer WHERE id = $1 LIMIT 1;",
        [existingScore.composer_id]
      )
      if (cRes.rows.length > 0) {
        composerData = cRes.rows[0]
      }
    }

    if (!composerData) {
      const cByScoreRes = await client.query(
        `SELECT c.id, c.first_name, c.last_name, c.artistic_name, c.email, c.preferred_language
         FROM score s
         JOIN composer c ON s.composer_id = c.id
         WHERE s.id = $1 OR s.slug = $1
         LIMIT 1;`,
        [id]
      )
      if (cByScoreRes.rows.length > 0) {
        composerData = cByScoreRes.rows[0]
      }
    }

    // 4. Actualizar estado a ARCHIVED en PostgreSQL (soft-delete sin perder trazabilidad)
    const uRes = await client.query(
      `UPDATE score 
       SET status = 'ARCHIVED',
           unpublish_reason = $1,
           unpublished_at = NOW(),
           unpublished_by = 'admin',
           updated_at = NOW()
       WHERE id = $2
       RETURNING *;`,
      [unpublishReason, existingScore.id]
    )
    updatedScore = uRes.rows[0] || existingScore
  } catch (dbErr: any) {
    console.error("❌ [UNPUBLISH SCORE ADMIN] Error en base de datos:", dbErr.message)
    return res.status(500).json({
      success: false,
      message: "Error al registrar la despublicación en la base de datos.",
      error: dbErr.message,
    })
  } finally {
    await client.end().catch(() => {})
  }

  // 5. Intentar sincronizar con ScoreModuleService si está disponible
  try {
    const scoreModuleService = req.scope.resolve(SCORE_MODULE)
    await scoreModuleService.updateScores({
      id: existingScore.id,
      status: "ARCHIVED",
      unpublish_reason: unpublishReason,
      unpublished_by: "admin",
    }).catch(() => {})
  } catch (err: any) {
    console.warn("⚠️ [UNPUBLISH SCORE ADMIN] updateScores omitido:", err.message)
  }

  // 6. Enviar notificación por correo al compositor en segundo plano (no bloqueante)
  if (composerData && composerData.email) {
    recipientEmail = composerData.email.trim()
    emailDispatched = true
    const composerFullName = `${composerData.first_name || ""} ${composerData.last_name || ""}`.trim()
    const artisticName = composerData.artistic_name || composerFullName || "Estimado(a) Maestro(a)"
    const composerLang = composerData.preferred_language === "en" ? "en" : "es"

    ;(async () => {
      try {
        const html = generateScoreUnpublishedByAdminNotificationHTML({
          composerName: composerFullName || artisticName,
          artisticName,
          scoreTitle: existingScore.title,
          reason: unpublishReason,
          salesCount,
          dashboardUrl: `${STOREFRONT_URL}/compositor/dashboard?tab=partituras`,
          lang: composerLang,
        })

        const sendRes = await sendEmail({
          to: recipientEmail,
          bcc: [process.env.SUPPORT_EMAIL || "soporte@pianocolombia.com", "edwin.soto@globalbit.co"],
          subject: EMAIL_SUBJECTS.scoreUnpublishedByAdmin[composerLang](existingScore.title),
          html,
        })

        console.log(`📧 [SCORE UNPUBLISHED BY ADMIN] Notificación despachada a ${recipientEmail} (Resultado: ${sendRes?.success ? "Éxito" : "Fallo"})`)
      } catch (emailErr: any) {
        console.error(`❌ [SCORE UNPUBLISHED BY ADMIN] Error enviando correo a ${recipientEmail}:`, emailErr.message)
      }
    })().catch(() => {})
  } else {
    console.warn(`⚠️ [SCORE UNPUBLISHED BY ADMIN] Partitura "${existingScore.title}" sin correo de autor asociado.`)
  }

  return res.status(200).json({
    success: true,
    score: updatedScore || existingScore,
    sales_count: salesCount,
    email_sent: emailDispatched,
    recipient: recipientEmail || null,
    message: recipientEmail
      ? `Partitura retirada de la tienda. Se notificó al autor (${recipientEmail}) con el motivo ingresado.`
      : "Partitura retirada de la tienda exitosamente.",
  })
}
