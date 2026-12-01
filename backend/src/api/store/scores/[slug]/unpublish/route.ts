import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SCORE_MODULE } from "../../../../../modules/score"
import { COMPOSER_MODULE } from "../../../../../modules/composer"
import { getAdminAndModeratorEmailsFromDB } from "../../../../../lib/admin-recipient-service"
import { Client } from "pg"
import { ensureScoreSchema, countScoreSales } from "../../../../../lib/score-db-helper"
import {
  sendEmail,
  generateScoreUnpublishedByComposerNotificationHTML,
  generateComposerScoreUnpublishedConfirmationHTML,
  extractLanguage,
  EMAIL_SUBJECTS,
  STOREFRONT_URL,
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
  const { slug } = req.params
  const body = (req.body as any) || {}
  const reason = (body.reason || "").trim() || "Retirada voluntariamente por el autor."
  const requestingComposerId = body.composer_id

  let existingScore: any = null
  let composerData: any = null
  let updatedScore: any = null
  let salesCount = 0

  const client = getPgClient()
  try {
    await client.connect()
    await ensureScoreSchema(client)

    // 1. Obtener partitura por slug o id
    const sRes = await client.query(
      "SELECT * FROM score WHERE slug = $1 OR id = $1 LIMIT 1;",
      [slug]
    )
    if (sRes.rows.length > 0) {
      existingScore = sRes.rows[0]
    }

    if (!existingScore) {
      return res.status(404).json({
        success: false,
        message: "Partitura no encontrada",
      })
    }

    // Validar pertenencia si se envía composer_id
    if (requestingComposerId && existingScore.composer_id && existingScore.composer_id !== requestingComposerId) {
      return res.status(403).json({
        success: false,
        message: "No tienes autorización para despublicar esta partitura.",
      })
    }

    // 2. Conteo de ventas históricas
    salesCount = await countScoreSales(client, existingScore.id)

    // 3. Obtener información del compositor
    if (existingScore.composer_id) {
      const cRes = await client.query(
        "SELECT id, first_name, last_name, artistic_name, email, preferred_language FROM composer WHERE id = $1 LIMIT 1;",
        [existingScore.composer_id]
      )
      if (cRes.rows.length > 0) {
        composerData = cRes.rows[0]
      }
    }

    // 4. Actualizar estado a ARCHIVED
    const uRes = await client.query(
      `UPDATE score 
       SET status = 'ARCHIVED',
           unpublish_reason = $1,
           unpublished_at = NOW(),
           unpublished_by = 'composer',
           updated_at = NOW()
       WHERE id = $2
       RETURNING *;`,
      [reason, existingScore.id]
    )
    updatedScore = uRes.rows[0] || existingScore
  } catch (dbErr: any) {
    console.error("❌ [UNPUBLISH SCORE COMPOSER] Error en base de datos:", dbErr.message)
    return res.status(500).json({
      success: false,
      message: "Error al registrar la despublicación en la base de datos.",
      error: dbErr.message,
    })
  } finally {
    await client.end().catch(() => {})
  }

  // 5. Sincronizar con ScoreModuleService
  try {
    const scoreModuleService = req.scope.resolve(SCORE_MODULE)
    await scoreModuleService.updateScores({
      id: existingScore.id,
      status: "ARCHIVED",
      unpublish_reason: reason,
      unpublished_by: "composer",
    }).catch(() => {})
  } catch (err: any) {
    console.warn("⚠️ [UNPUBLISH SCORE COMPOSER] updateScores omitido:", err.message)
  }

  // 6. Flujo de correos en segundo plano (asíncrono, no bloqueante)
  ;(async () => {
    try {
      const composerFullName = `${composerData?.first_name || ""} ${composerData?.last_name || ""}`.trim()
      const composerDisplayName = composerData?.artistic_name || composerFullName || "Compositor"
      const composerLang = composerData?.preferred_language === "en" ? "en" : "es"
      const scoreTitleFinal = existingScore.title

      // A. Notificar a Administradores y Moderadores
      const adminRecipients = await getAdminAndModeratorEmailsFromDB(req)
      const adminPromises = adminRecipients.map((admin) => {
        const adminLang = extractLanguage(req)
        const html = generateScoreUnpublishedByComposerNotificationHTML({
          adminName: admin.name,
          composerName: composerFullName || composerDisplayName,
          artisticName: composerDisplayName,
          scoreTitle: scoreTitleFinal,
          reason,
          salesCount,
          adminDashboardUrl: `${STOREFRONT_URL}/admin/partituras`,
          lang: adminLang,
        })

        return sendEmail({
          to: admin.email,
          subject: EMAIL_SUBJECTS.scoreUnpublishedByComposer[adminLang](scoreTitleFinal, composerDisplayName),
          html,
        }).catch((err) => console.warn(`Error notificando despublicación a admin ${admin.email}:`, err.message))
      })

      // B. Enviar confirmación al propio compositor
      if (composerData?.email) {
        const confHtml = generateComposerScoreUnpublishedConfirmationHTML({
          composerName: composerFullName || composerDisplayName,
          artisticName: composerDisplayName,
          scoreTitle: scoreTitleFinal,
          reason,
          salesCount,
          dashboardUrl: `${STOREFRONT_URL}/compositor/dashboard?tab=partituras`,
          lang: composerLang,
        })

        adminPromises.push(
          sendEmail({
            to: composerData.email,
            subject: EMAIL_SUBJECTS.scoreUnpublishedComposerConfirmation[composerLang](scoreTitleFinal),
            html: confHtml,
          }).catch((err) => console.warn(`Error enviando confirmación de retiro a compositor ${composerData.email}:`, err.message))
        )
      }

      await Promise.allSettled(adminPromises)
      console.log(`✅ [SCORE UNPUBLISHED BY COMPOSER] Notificaciones por correo despachadas para "${scoreTitleFinal}".`)
    } catch (emailErr: any) {
      console.warn("⚠️ [SCORE UNPUBLISHED BY COMPOSER] Error en envío de correos:", emailErr.message)
    }
  })().catch(() => {})

  return res.status(200).json({
    success: true,
    score: updatedScore || existingScore,
    sales_count: salesCount,
    message: salesCount > 0
      ? `Partitura retirada de la tienda. Los compradores anteriores conservan su derecho a descargarla.`
      : `Partitura retirada de la tienda con éxito.`,
  })
}
