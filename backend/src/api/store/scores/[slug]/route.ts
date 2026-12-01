import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SCORE_MODULE } from "../../../../modules/score"
import { COMPOSER_MODULE } from "../../../../modules/composer"
import { getAdminAndModeratorEmailsFromDB } from "../../../../lib/admin-recipient-service"
import {
  sendEmail,
  generateScoreSubmittedAdminNotificationHTML,
  generateComposerScoreSubmittedConfirmationHTML,
  extractLanguage,
  EMAIL_SUBJECTS,
  STOREFRONT_URL,
} from "../../../../lib/resend-mailer"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const scoreModuleService = req.scope.resolve(SCORE_MODULE)
    const composerModuleService = req.scope.resolve(COMPOSER_MODULE)
    const { slug } = req.params

    let scores = await scoreModuleService.listScores({ slug }, { take: 1 })
    if (!scores || scores.length === 0) {
      // Intentar buscar por id
      scores = await scoreModuleService.listScores({ id: slug }, { take: 1 })
    }

    if (!scores || scores.length === 0) {
      return res.status(404).json({ message: "Partitura no encontrada" })
    }

    const score = scores[0]
    const includeUnpublished = req.query?.include_unpublished === "true"
    if (score.status !== "APPROVED" && !includeUnpublished) {
      return res.status(404).json({
        message: "Esta partitura no se encuentra disponible actualmente en la tienda pública.",
        unavailable: true,
        status: score.status,
      })
    }
    let composer: any = null

    if (score.composer_id) {
      const composers = await composerModuleService.listComposers({ id: score.composer_id }, { take: 1 })
      composer = composers && composers.length > 0 ? composers[0] : null
    }

    let safeUsd = Number(score.price_usd) || 0
    if (safeUsd >= 100) {
      safeUsd = Math.round(safeUsd / 100)
    } else if (safeUsd <= 0 && Number(score.price_cop) > 0) {
      safeUsd = Math.round(Number(score.price_cop) / 3900)
    }

    return res.status(200).json({
      score: {
        ...score,
        price_usd: safeUsd,
        composer,
      },
    })
  } catch (error: any) {
    return res.status(500).json({
      message: "Error fetching score details",
      error: error.message,
    })
  }
}

export async function PUT(req: MedusaRequest, res: MedusaResponse) {
  try {
    const scoreModuleService = req.scope.resolve(SCORE_MODULE)
    const composerModuleService = req.scope.resolve(COMPOSER_MODULE)
    const { slug } = req.params

    let scores = await scoreModuleService.listScores({ slug }, { take: 1 })
    if (!scores || scores.length === 0) {
      scores = await scoreModuleService.listScores({ id: slug }, { take: 1 })
    }

    if (!scores || scores.length === 0) {
      return res.status(404).json({ message: "Partitura no encontrada" })
    }

    const existing = scores[0]
    const body = (req.body as any) || {}

    const wasApproved = existing.status === "APPROVED"

    const updatePayload: Record<string, any> = {
      id: existing.id,
      status: "IN_REVIEW", // Inactivar inmediatamente si se edita para revisión técnica
      rejection_notes: null,
      unpublish_reason: null,
      unpublished_at: null,
      unpublished_by: null,
    }

    if (body.title) updatePayload.title = body.title
    if (body.genre) updatePayload.genre = body.genre
    if (body.difficulty) updatePayload.difficulty = body.difficulty
    if (body.price_cop !== undefined) updatePayload.price_cop = Number(body.price_cop)
    if (body.price_usd !== undefined) updatePayload.price_usd = Number(body.price_usd)
    if (body.audio_preview_url || body.audio_sample_url) {
      updatePayload.audio_sample_url = body.audio_preview_url || body.audio_sample_url
    }
    if (body.description !== undefined || body.description_es !== undefined) {
      const rawDesc = body.description !== undefined ? body.description : body.description_es
      const trimmedDesc = typeof rawDesc === "string" ? rawDesc.trim() : ""
      updatePayload.description_es = trimmedDesc || null
      if (!trimmedDesc) {
        updatePayload.description_en = null
      } else if (!body.description_en) {
        try {
          const transUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=${encodeURIComponent(trimmedDesc)}`;
          const transRes = await fetch(transUrl);
          if (transRes.ok) {
            const transJson: any = await transRes.json();
            if (Array.isArray(transJson) && Array.isArray(transJson[0])) {
              updatePayload.description_en = transJson[0].map((s: any) => s[0]).join('');
            }
          }
        } catch (err: any) {
          console.warn("Auto-traducción en update omitida:", err.message);
        }
      }
    }
    if (body.description_en) {
      updatePayload.description_en = body.description_en;
    }
    if (body.tonality !== undefined) updatePayload.tonality = body.tonality
    if (body.instrumentation !== undefined) updatePayload.instrumentation = body.instrumentation
    if (body.pages_count) updatePayload.pages_count = Number(body.pages_count)
    if (body.preview_images) updatePayload.preview_images = body.preview_images
    if (body.preview_pdf_url) updatePayload.preview_pdf_url = body.preview_pdf_url
    if (body.original_pdf_url) updatePayload.original_pdf_url = body.original_pdf_url

    const updatedScore = await scoreModuleService.updateScores(updatePayload)

    // Notificar a moderadores y administradores de la modificación / subsanación en segundo plano (no bloqueante)
    ;(async () => {
      try {
        let composerInfo: any = null
        if (existing.composer_id) {
          composerInfo = await composerModuleService.retrieveComposer(existing.composer_id).catch(() => null)
        }
        const lang = extractLanguage(req)
        const adminRecipients = await getAdminAndModeratorEmailsFromDB(req)
        const composerFullName = `${composerInfo?.first_name || ""} ${composerInfo?.last_name || ""}`.trim()
        const composerDisplayName = composerInfo?.artistic_name || composerFullName || "Compositor PC"
        const scoreTitleFinal = updatePayload.title || existing.title
        const isResubmission = existing.status === "REJECTED"

        const subject = isResubmission
          ? EMAIL_SUBJECTS.adminScoreResubmitted[lang](scoreTitleFinal)
          : `${EMAIL_SUBJECTS.adminScoreSubmitted[lang](scoreTitleFinal)} (${lang === "en" ? "Modified" : "Modificada"})`

        console.log(`📧 [SCORE EDITED] Notificando en segundo plano a ${adminRecipients.length} administradores sobre ${isResubmission ? "subsanación" : "edición"} de "${scoreTitleFinal}"`)

        const emailPromises: Promise<any>[] = adminRecipients.map((admin) => {
          const html = generateScoreSubmittedAdminNotificationHTML({
            adminName: admin.name,
            composerName: composerFullName || composerDisplayName,
            artisticName: composerDisplayName,
            scoreTitle: scoreTitleFinal,
            genre: updatePayload.genre || existing.genre,
            difficulty: updatePayload.difficulty || existing.difficulty,
            priceCop: updatePayload.price_cop || existing.price_cop,
            adminDashboardUrl: `${STOREFRONT_URL}/admin/partituras`,
            lang,
          })

          return sendEmail({
            to: admin.email,
            subject,
            html,
          }).catch((err) => console.warn(`Error enviando notificación de partitura editada a ${admin.email}:`, err.message))
        })

        // Enviar confirmación formal al compositor sobre la actualización / subsanación de su partitura
        if (composerInfo?.email) {
          const composerLang = (composerInfo.preferred_language === "en" ? "en" : "es")
          const composerConfHtml = generateComposerScoreSubmittedConfirmationHTML({
            composerName: composerFullName || composerDisplayName,
            artisticName: composerDisplayName,
            scoreTitle: scoreTitleFinal,
            genre: updatePayload.genre || existing.genre,
            dashboardUrl: `${STOREFRONT_URL}/compositor/dashboard/partituras`,
            lang: composerLang,
          })

          emailPromises.push(
            sendEmail({
              to: composerInfo.email,
              subject: EMAIL_SUBJECTS.composerScoreSubmitted[composerLang](scoreTitleFinal),
              html: composerConfHtml,
            }).catch((err) => console.warn(`Error enviando confirmación de partitura al compositor ${composerInfo.email}:`, err.message))
          )
        }

        await Promise.allSettled(emailPromises)
        console.log(`✅ [SCORE EDITED] Notificaciones para "${scoreTitleFinal}" finalizadas con éxito.`)
      } catch (emailErr: any) {
        console.warn("Error enviando notificaciones de edición de partitura:", emailErr.message)
      }
    })().catch((err) => console.warn("Error en tarea asíncrona de correos en edición:", err.message))

    return res.status(200).json({
      success: true,
      message: wasApproved 
        ? "La partitura ha sido actualizada. Debido a los cambios, ha pasado a estado EN REVISIÓN y no será visible en la tienda hasta que sea aprobada nuevamente." 
        : "Partitura actualizada y enviada a revisión técnica.",
      score: updatedScore,
    })
  } catch (error: any) {
    return res.status(500).json({
      message: "Error updating score",
      error: error.message,
    })
  }
}

