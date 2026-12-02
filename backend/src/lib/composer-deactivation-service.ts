import { MedusaRequest } from "@medusajs/framework/http"
import { Client } from "pg"
import {
  connectPgClient,
  ensureScoreSchema,
  countComposerPurchasedLicenses,
} from "./score-db-helper"
import {
  DeactivationActor,
  resolveDeactivationReason,
} from "./composer-deactivation-reasons"
import { getAdminAndModeratorEmailsFromDB } from "./admin-recipient-service"
import {
  sendEmail,
  extractLanguage,
  EMAIL_SUBJECTS,
  STOREFRONT_URL,
  generateComposerDeactivatedHTML,
  generateAdminComposerDeactivatedAlertHTML,
} from "./resend-mailer"

export interface DeactivateComposerInput {
  req: MedusaRequest
  actor: DeactivationActor
  composerId?: string
  composerEmail?: string
  actorEmail?: string
  reasonCode: string
  reasonDetail?: string | null
}

export async function deactivateComposerAccount(input: DeactivateComposerInput) {
  const {
    req,
    actor,
    composerId,
    composerEmail,
    actorEmail,
    reasonCode,
    reasonDetail,
  } = input

  const reqLang = extractLanguage(req)
  const resolved = resolveDeactivationReason(actor, reasonCode, reasonDetail, reqLang)

  if (!resolved.valid) {
    return {
      ok: false as const,
      status: 400,
      message: resolved.error || "Motivo de baja inválido.",
    }
  }

  let client: Client | null = null
  try {
    client = await connectPgClient()
    await ensureScoreSchema(client)

    // 1. Buscar compositor por ID o email
    let composerRow: any = null
    if (composerId && composerId.trim()) {
      const resById = await client.query(
        "SELECT * FROM composer WHERE id = $1 LIMIT 1;",
        [composerId.trim()]
      )
      if (resById.rows.length > 0) composerRow = resById.rows[0]
    }
    if (!composerRow && composerEmail && composerEmail.trim()) {
      const resByEmail = await client.query(
        "SELECT * FROM composer WHERE LOWER(email) = LOWER($1) LIMIT 1;",
        [composerEmail.trim()]
      )
      if (resByEmail.rows.length > 0) composerRow = resByEmail.rows[0]
    }

    if (!composerRow) {
      return {
        ok: false as const,
        status: 404,
        message:
          reqLang === "en"
            ? "Composer account not found."
            : "Cuenta de compositor no encontrada.",
      }
    }

    if (composerRow.status === "DEACTIVATED") {
      return {
        ok: false as const,
        status: 400,
        message:
          reqLang === "en"
            ? "This composer account is already deactivated."
            : "Esta cuenta de compositor ya se encuentra dada de baja.",
      }
    }

    // 2. Contar licencias previamente compradas (SE PRESERVAN INTACTAS)
    const purchasedLicensesPreserved = await countComposerPurchasedLicenses(
      client,
      composerRow.id
    )

    // 3. Despublicar / archivar todas las obras activas o en revisión del compositor
    //    SIN eliminar registros ni PDFs maestros en R2 para que compradores puedan descargar siempre
    const unpublishNote =
      actor === "composer"
        ? `Cuenta de compositor dada de baja por el autor (${resolved.fullReasonEs})`
        : `Cuenta de compositor dada de baja por administración (${resolved.fullReasonEs})`

    const archivedScoresRes = await client.query(
      `UPDATE score
       SET
         status = 'ARCHIVED',
         is_featured = false,
         unpublish_reason = $1,
         unpublished_at = NOW(),
         unpublished_by = $2,
         updated_at = NOW()
       WHERE composer_id = $3
         AND status IN ('APPROVED', 'IN_REVIEW', 'DRAFT')
       RETURNING id;`,
      [
        unpublishNote,
        actor === "composer" ? "composer_deactivation" : "admin_deactivation",
        composerRow.id,
      ]
    )
    const scoresArchivedCount = archivedScoresRes.rows.length

    // 4. Actualizar estado del compositor a DEACTIVATED (soft deactivation)
    const updatedCompRes = await client.query(
      `UPDATE composer
       SET
         status = 'DEACTIVATED',
         is_featured = false,
         deactivation_reason_code = $1,
         deactivation_reason_label = $2,
         deactivation_reason_detail = $3,
         deactivated_at = NOW(),
         deactivated_by = $4,
         deactivated_by_email = $5,
         updated_at = NOW()
       WHERE id = $6
       RETURNING *;`,
      [
        resolved.code,
        resolved.label_es,
        resolved.detail,
        actor,
        actorEmail || (actor === "composer" ? composerRow.email : null),
        composerRow.id,
      ]
    )
    const updatedComposer = updatedCompRes.rows[0] || composerRow

    // 5. Registrar evento en tabla de métricas composer_deactivation_log
    const composerFullName = `${composerRow.first_name || ""} ${composerRow.last_name || ""}`.trim()
    const displayName = composerRow.artistic_name || composerFullName || composerRow.email
    const logId = `cdl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`

    await client.query(
      `INSERT INTO composer_deactivation_log (
        id, composer_id, composer_name, composer_email,
        reason_code, reason_label, reason_detail,
        deactivated_by, deactivated_by_email,
        scores_archived_count, purchased_licenses_preserved, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW());`,
      [
        logId,
        composerRow.id,
        displayName,
        composerRow.email || null,
        resolved.code,
        resolved.label_es,
        resolved.detail,
        actor,
        actorEmail || (actor === "composer" ? composerRow.email : null),
        scoresArchivedCount,
        purchasedLicensesPreserved,
      ]
    )

    // 6. Enviar notificaciones por correo en segundo plano (no bloqueante)
    const composerLang = composerRow.preferred_language === "en" ? "en" : "es"
    ;(async () => {
      try {
        const emailTasks: Promise<any>[] = []

        if (composerRow.email) {
          const subject =
            actor === "composer"
              ? EMAIL_SUBJECTS.composerDeactivatedSelfConfirmation[composerLang]
              : EMAIL_SUBJECTS.composerDeactivatedByAdmin[composerLang]

          const html = generateComposerDeactivatedHTML({
            composerName: composerFullName || displayName,
            artisticName: displayName,
            reasonLabel: composerLang === "en" ? resolved.label_en : resolved.label_es,
            reasonDetail: resolved.detail,
            deactivatedBy: actor,
            scoresArchivedCount,
            purchasedLicensesPreserved,
            lang: composerLang,
          })

          emailTasks.push(
            sendEmail({
              to: composerRow.email.trim(),
              bcc: [process.env.SUPPORT_EMAIL || "soporte@pianocolombia.com"],
              subject,
              html,
            }).catch((err) =>
              console.warn(`⚠️ [DEACTIVATE COMPOSER] Error correo al compositor:`, err.message)
            )
          )
        }

        if (actor === "composer") {
          const admins = await getAdminAndModeratorEmailsFromDB(req)
          for (const admin of admins) {
            const html = generateAdminComposerDeactivatedAlertHTML({
              adminName: admin.name,
              composerName: composerFullName || displayName,
              artisticName: displayName,
              composerEmail: composerRow.email || "",
              reasonLabel: resolved.label_es,
              reasonDetail: resolved.detail,
              scoresArchivedCount,
              purchasedLicensesPreserved,
              adminDashboardUrl: `${STOREFRONT_URL}/admin/compositores`,
              lang: "es",
            })
            emailTasks.push(
              sendEmail({
                to: admin.email,
                subject: EMAIL_SUBJECTS.composerDeactivatedBySelfAdminAlert.es(displayName),
                html,
              }).catch((err) =>
                console.warn(`⚠️ [DEACTIVATE COMPOSER] Error correo al admin ${admin.email}:`, err.message)
              )
            )
          }
        }

        await Promise.allSettled(emailTasks)
      } catch (emailErr: any) {
        console.warn("⚠️ [DEACTIVATE COMPOSER] Error general en notificaciones:", emailErr.message)
      }
    })().catch(() => {})

    return {
      ok: true as const,
      status: 200,
      composer: {
        id: updatedComposer.id,
        status: updatedComposer.status,
        deactivation_reason_code: updatedComposer.deactivation_reason_code,
        deactivation_reason_label: updatedComposer.deactivation_reason_label,
        deactivation_reason_detail: updatedComposer.deactivation_reason_detail,
        deactivated_at: updatedComposer.deactivated_at,
        deactivated_by: updatedComposer.deactivated_by,
      },
      scores_archived_count: scoresArchivedCount,
      purchased_licenses_preserved: purchasedLicensesPreserved,
      message:
        reqLang === "en"
          ? `Composer account deactivated and unpublished from the store. ${scoresArchivedCount} score(s) archived. ${purchasedLicensesPreserved} purchased buyer license(s) remain fully downloadable.`
          : `Cuenta de compositor dada de baja y despublicada de la tienda. Se archivaron ${scoresArchivedCount} obra(s) y se garantizó el acceso continuo a ${purchasedLicensesPreserved} licencia(s) comprada(s) por usuarios.`,
    }
  } catch (error: any) {
    console.error("❌ [DEACTIVATE COMPOSER] Error crítico:", error)
    return {
      ok: false as const,
      status: 500,
      message:
        reqLang === "en"
          ? "Error deactivating composer account."
          : "Error al dar de baja la cuenta del compositor.",
      error: error.message,
    }
  } finally {
    if (client) await client.end().catch(() => {})
  }
}
