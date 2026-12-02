import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { COMPOSER_MODULE } from "../../../../../modules/composer"
import { Client } from "pg"
import { connectPgClient, ensureScoreSchema } from "../../../../../lib/score-db-helper"
import {
  sendEmail,
  generateComposerApprovedHTML,
  EMAIL_SUBJECTS,
  STOREFRONT_URL,
} from "../../../../../lib/resend-mailer"

export const AUTHENTICATE = false

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate")
  let client: Client | null = null
  try {
    const composerModuleService = req.scope.resolve(COMPOSER_MODULE)
    const { id } = req.params

    // 1. Actualizar directamente en PostgreSQL (garantía atómica de status = 'APPROVED' y limpieza de baja)
    let updatedRow: any = null
    client = await connectPgClient()
    await ensureScoreSchema(client)

    const updRes = await client.query(
      `UPDATE composer
       SET status = 'APPROVED',
           rejection_reason = NULL,
           deactivation_reason_code = NULL,
           deactivation_reason_label = NULL,
           deactivation_reason_detail = NULL,
           deactivated_at = NULL,
           deactivated_by = NULL,
           deactivated_by_email = NULL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *;`,
      [id]
    )

    if (updRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Compositor no encontrado.",
      })
    }

    updatedRow = updRes.rows[0]

    // Reactivar partituras que estaban en revisión por edición de perfil
    try {
      await client.query(
        "UPDATE score SET status = 'APPROVED', updated_at = NOW() WHERE composer_id = $1 AND status = 'IN_REVIEW';",
        [id]
      )
      console.log(`✅ [COMPOSER APPROVED/REACTIVATED] Compositor ${id} (${updatedRow.email}) actualizado a APPROVED en PostgreSQL.`)
    } catch (dbErr) {
      console.warn("⚠️ Error reactivando partituras al aprobar compositor:", dbErr)
    } finally {
      if (client) {
        await client.end().catch(() => {})
        client = null
      }
    }

    // 2. Sincronizar con el módulo ORM de Medusa (no bloqueante si el enum/esquema difiere)
    try {
      await composerModuleService.updateComposers({
        id,
        status: "APPROVED",
        rejection_reason: null,
      })
    } catch (ormErr: any) {
      console.warn("⚠️ [APPROVE COMPOSER] Sincronización ORM omitida (ya persistido en PostgreSQL):", ormErr.message)
    }

    // 3. Enviar correo de felicitación y aprobación/reactivación al compositor en segundo plano
    if (updatedRow && updatedRow.email) {
      const composerFullName = `${updatedRow.first_name || ""} ${updatedRow.last_name || ""}`.trim()
      const artisticName = updatedRow.artistic_name || composerFullName
      const composerLang = updatedRow.preferred_language === "en" ? "en" : "es"

      ;(async () => {
        try {
          await sendEmail({
            to: updatedRow.email,
            bcc: [process.env.SUPPORT_EMAIL || "soporte@pianocolombia.com", "edwin.soto@globalbit.co"],
            subject: EMAIL_SUBJECTS.composerApproved[composerLang],
            html: generateComposerApprovedHTML({
              composerName: composerFullName,
              artisticName,
              loginUrl: `${STOREFRONT_URL}/compositor/login`,
              lang: composerLang,
            }),
          })
          console.log(`📧 Correo de aprobación/reactivación enviado exitosamente a ${updatedRow.email} (Idioma: ${composerLang})`)
        } catch (emailErr: any) {
          console.warn("⚠️ Error enviando correo de aprobación al compositor:", emailErr.message)
        }
      })().catch(() => {})
    }

    return res.status(200).json({
      success: true,
      composer: updatedRow,
      message: "Compositor aprobado/reactivado exitosamente. Ya puede iniciar sesión y operar en la plataforma.",
    })
  } catch (error: any) {
    if (client) await client.end().catch(() => {})
    return res.status(500).json({
      success: false,
      message: "Error approving composer",
      error: error.message,
    })
  }
}
