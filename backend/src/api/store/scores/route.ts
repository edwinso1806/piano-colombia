import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SCORE_MODULE } from "../../../modules/score"
import { COMPOSER_MODULE } from "../../../modules/composer"
import { getAdminAndModeratorEmailsFromDB } from "../../../lib/admin-recipient-service"
import { Client } from "pg"
import {
  sendEmail,
  generateScoreSubmittedAdminNotificationHTML,
  generateComposerScoreSubmittedConfirmationHTML,
  extractLanguage,
  EMAIL_SUBJECTS,
  STOREFRONT_URL,
} from "../../../lib/resend-mailer"

import { ensureScoreSchema } from "../../../lib/score-db-helper"

function getPgClient() {
  return new Client({
    connectionString: process.env.DATABASE_URL || "postgres://postgres:Colombia-93@localhost:5432/piano_colombia_db"
  })
}

async function ensureScoreColumns(client: Client) {
  try {
    await ensureScoreSchema(client)
  } catch (err: any) {
    console.warn("⚠️ [ensureScoreColumns]:", err.message)
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const pgClient = getPgClient()
    try {
      await pgClient.connect()
      await ensureScoreColumns(pgClient)
    } catch (_) {
    } finally {
      await pgClient.end().catch(() => {})
    }

    const scoreModuleService = req.scope.resolve(SCORE_MODULE)
    const composerModuleService = req.scope.resolve(COMPOSER_MODULE)

    const { difficulty, genre, is_featured, limit = 50, offset = 0, composer_id, status } = req.query as Record<string, any>

    const filters: Record<string, any> = {}
    if (composer_id) {
      filters.composer_id = composer_id
      if (status && status !== "all") {
        filters.status = status
      }
    } else {
      filters.status = "APPROVED"
    }

    if (difficulty && difficulty !== "all") filters.difficulty = difficulty
    if (genre && genre !== "all") filters.genre = genre
    if (is_featured !== undefined) filters.is_featured = is_featured === "true"

    const [scores, count] = await scoreModuleService.listAndCountScores(filters, {
      take: Number(limit),
      skip: Number(offset),
      order: { created_at: "DESC" },
    })

    // Enriquecer con datos del compositor
    const composerIds = Array.from(new Set(scores.map((s: any) => s.composer_id)))
    const composers = await composerModuleService.listComposers({
      id: composerIds,
    })
    const composerMap = new Map(composers.map((c: any) => [c.id, c]))

    const enrichedScores = scores.map((s: any) => {
      let safeUsd = Number(s.price_usd) || 0
      if (safeUsd >= 100) {
        safeUsd = Math.round(safeUsd / 100)
      } else if (safeUsd <= 0 && Number(s.price_cop) > 0) {
        safeUsd = Math.round(Number(s.price_cop) / 3900)
      }
      return {
        ...s,
        price_usd: safeUsd,
        composer: composerMap.get(s.composer_id) || null,
      }
    })

    return res.status(200).json({
      scores: enrichedScores,
      count,
    })
  } catch (error: any) {
    return res.status(500).json({
      message: "Error fetching catalog scores",
      error: error.message,
    })
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    const scoreModuleService = req.scope.resolve(SCORE_MODULE)
    const composerModuleService = req.scope.resolve(COMPOSER_MODULE)

    const {
      title,
      composer_id,
      composer_name,
      genre = "Pasillo",
      difficulty = "INTERMEDIO",
      price_cop = 45000,
      price_usd = 12,
      audio_preview_url,
      description,
      tonality,
      instrumentation,
      terms_accepted,
      tags,
      pages_count,
      preview_images,
      preview_pdf_url,
      original_pdf_url,
    } = (req.body as any) || {}

    if (!title) {
      return res.status(400).json({
        message: "El título de la partitura es obligatorio",
      })
    }

    // Asegurar columnas en PostgreSQL si aún no existen
    const pgClient = getPgClient()
    try {
      await pgClient.connect()
      await ensureScoreColumns(pgClient)
    } finally {
      await pgClient.end().catch(() => {})
    }

    // Resolve or find composer
    let finalComposerId = composer_id
    let composerInfo: any = null

    if (finalComposerId) {
      const composers = await composerModuleService.listComposers({ id: finalComposerId }, { take: 1 })
      if (composers && composers.length > 0) {
        composerInfo = composers[0]
      }
    }

    if (!finalComposerId) {
      const [composers] = await composerModuleService.listAndCountComposers({}, { take: 1 })
      if (composers && composers.length > 0) {
        finalComposerId = composers[0].id
        composerInfo = composers[0]
      } else {
        finalComposerId = "comp_adolfo"
      }
    }

    const baseSlug = title
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "")
    const slug = `${baseSlug}-${Math.floor(100 + Math.random() * 900)}`

    const ismn = `979-0-901314-${Math.floor(10 + Math.random() * 90)}-${Math.floor(1 + Math.random() * 9)}`

    // Traducción automática asistida si no se proporcionó descripción en inglés
    let finalDescriptionEn: string | null = (req.body as any)?.description_en || null;
    if (!finalDescriptionEn && description && description.trim()) {
      try {
        const transUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=${encodeURIComponent(description)}`;
        const transRes = await fetch(transUrl);
        if (transRes.ok) {
          const transJson: any = await transRes.json();
          if (Array.isArray(transJson) && Array.isArray(transJson[0])) {
            finalDescriptionEn = transJson[0].map((s: any) => s[0]).join('');
          }
        }
      } catch (err: any) {
        console.warn("Auto-traducción en backend omitida:", err.message);
      }
    }

    const newScore = await scoreModuleService.createScores({
      title,
      slug,
      composer_id: finalComposerId,
      genre: (genre || "PASILLO") as any,
      difficulty: (difficulty || "INTERMEDIO") as any,
      price_cop: Number(price_cop),
      price_usd: Number(price_usd),
      audio_sample_url: audio_preview_url || null,
      description_es: description || null,
      description_en: finalDescriptionEn,
      pages_count: Number(pages_count) || 4,
      tonality: tonality || null,
      instrumentation: instrumentation ? String(instrumentation).trim() : null,
      terms_accepted: Boolean(terms_accepted),
      status: "IN_REVIEW" as any,
      is_featured: false,
      preview_images: (Array.isArray(preview_images) ? preview_images : []) as any,
      preview_pdf_url: preview_pdf_url || `/preview-scores/${slug}.pdf`,
      original_pdf_url: original_pdf_url || `/master-scores/${slug}-master.pdf`,
    })

    // Enviar notificaciones por correo en segundo plano de forma no bloqueante (despacho asíncrono)
    ;(async () => {
      try {
        const lang = extractLanguage(req)
        const adminRecipients = await getAdminAndModeratorEmailsFromDB(req)
        const composerFullName = `${composerInfo?.first_name || ""} ${composerInfo?.last_name || ""}`.trim()
        const composerDisplayName = composerInfo?.artistic_name || composerFullName || composer_name || "Compositor PC"
        
        console.log(`📧 [NEW SCORE] Notificando en segundo plano a ${adminRecipients.length} administradores sobre nueva partitura "${title}"`)

        const emailPromises: Promise<any>[] = adminRecipients.map((admin) => {
          const html = generateScoreSubmittedAdminNotificationHTML({
            adminName: admin.name,
            composerName: composerFullName || composerDisplayName,
            artisticName: composerDisplayName,
            scoreTitle: title,
            genre,
            difficulty,
            priceCop: Number(price_cop),
            adminDashboardUrl: `${STOREFRONT_URL}/admin/partituras`,
            lang,
          })

          return sendEmail({
            to: admin.email,
            subject: EMAIL_SUBJECTS.adminScoreSubmitted[lang](title),
            html,
          }).catch((err) => console.warn(`Error enviando correo de partitura a ${admin.email}:`, err.message))
        })

        // Enviar confirmación formal de radicación de obra al correo del compositor
        if (composerInfo?.email) {
          const composerLang = (composerInfo.preferred_language === "en" ? "en" : "es")
          const composerConfHtml = generateComposerScoreSubmittedConfirmationHTML({
            composerName: composerFullName || composerDisplayName,
            artisticName: composerDisplayName,
            scoreTitle: title,
            genre,
            dashboardUrl: `${STOREFRONT_URL}/compositor/dashboard/partituras`,
            lang: composerLang,
          })

          emailPromises.push(
            sendEmail({
              to: composerInfo.email,
              subject: EMAIL_SUBJECTS.composerScoreSubmitted[composerLang](title),
              html: composerConfHtml,
            }).catch((err) => console.warn(`Error enviando confirmación de partitura al compositor ${composerInfo.email}:`, err.message))
          )
        }

        await Promise.allSettled(emailPromises)
        console.log(`✅ [NEW SCORE] Tarea de correos para "${title}" finalizada con éxito.`)
      } catch (emailErr: any) {
        console.warn("Error en despacho de notificaciones de partitura:", emailErr.message)
      }
    })().catch((err) => console.warn("Error en tarea asíncrona de correos:", err.message))

    return res.status(201).json({
      success: true,
      message: "Partitura recibida exitosamente e ingresada a la mesa técnica de revisión.",
      score: newScore,
    })
  } catch (error: any) {
    return res.status(500).json({
      message: "Error al registrar la partitura en el catálogo",
      error: error.message,
    })
  }
}
