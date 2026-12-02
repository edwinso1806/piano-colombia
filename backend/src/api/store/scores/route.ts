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

import { ensureScoreSchema, connectPgClient } from "../../../lib/score-db-helper"
import { resolveBilingualPair } from "../../../lib/auto-translate"

export const AUTHENTICATE = false

async function ensureScoreColumns(client: Client) {
  try {
    await ensureScoreSchema(client)
  } catch (err: any) {
    console.warn("⚠️ [ensureScoreColumns]:", err.message)
  }
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate")
  let pgClient: Client | null = null
  try {
    pgClient = await connectPgClient()
    await ensureScoreColumns(pgClient)

    const {
      difficulty,
      genre,
      is_featured,
      limit = 100,
      offset = 0,
      composer_id,
      composer_email,
      status,
    } = req.query as Record<string, any>

    const whereClauses: string[] = ["s.deleted_at IS NULL"]
    const params: any[] = []

    const hasComposerScope = Boolean(
      (composer_id && String(composer_id).trim()) ||
      (composer_email && String(composer_email).trim())
    )

    if (hasComposerScope) {
      const idVal = composer_id ? String(composer_id).trim() : ""
      const emailVal = composer_email ? String(composer_email).trim() : ""

      if (idVal && emailVal) {
        params.push(idVal, emailVal)
        whereClauses.push(
          `(s.composer_id = $${params.length - 1} OR LOWER(c.email) = LOWER($${params.length}))`
        )
      } else if (idVal) {
        params.push(idVal)
        whereClauses.push(`(s.composer_id = $${params.length} OR LOWER(c.email) = LOWER($${params.length}))`)
      } else if (emailVal) {
        params.push(emailVal)
        whereClauses.push(`LOWER(c.email) = LOWER($${params.length})`)
      }

      if (status && status !== "all" && status !== "todas") {
        params.push(String(status).toUpperCase())
        whereClauses.push(`s.status = $${params.length}`)
      }
    } else {
      whereClauses.push(`s.status = 'APPROVED'`)
      whereClauses.push(`(c.status IS NULL OR c.status = 'APPROVED')`)
    }

    if (difficulty && difficulty !== "all") {
      params.push(String(difficulty))
      whereClauses.push(`LOWER(s.difficulty) = LOWER($${params.length})`)
    }
    if (genre && genre !== "all") {
      params.push(String(genre))
      whereClauses.push(`LOWER(s.genre) = LOWER($${params.length})`)
    }
    if (is_featured !== undefined) {
      params.push(is_featured === "true")
      whereClauses.push(`s.is_featured = $${params.length}`)
    }

    const whereSql = whereClauses.join(" AND ")
    const countRes = await pgClient.query(
      `SELECT COUNT(*)::int AS total
       FROM score s
       LEFT JOIN composer c ON s.composer_id = c.id
       WHERE ${whereSql};`,
      params
    )
    const count = countRes.rows[0]?.total || 0

    const limitVal = Math.min(Math.max(1, Number(limit) || 100), 500)
    const offsetVal = Math.max(0, Number(offset) || 0)
    const queryParams = [...params, limitVal, offsetVal]

    const scoresRes = await pgClient.query(
      `SELECT
         s.*,
         c.id AS comp_id,
         c.first_name AS comp_first_name,
         c.last_name AS comp_last_name,
         c.artistic_name AS comp_artistic_name,
         c.slug AS comp_slug,
         c.email AS comp_email,
         c.region AS comp_region,
         c.photo_url AS comp_photo_url,
         c.bio_es AS comp_bio_es,
         c.bio_en AS comp_bio_en,
         c.status AS comp_status
       FROM score s
       LEFT JOIN composer c ON s.composer_id = c.id
       WHERE ${whereSql}
       ORDER BY s.created_at DESC
       LIMIT $${queryParams.length - 1}
       OFFSET $${queryParams.length};`,
      queryParams
    )

    const enrichedScores = scoresRes.rows.map((row: any) => {
      let safeUsd = Number(row.price_usd) || 0
      if (safeUsd >= 100) {
        safeUsd = Math.round(safeUsd / 100)
      } else if (safeUsd <= 0 && Number(row.price_cop) > 0) {
        safeUsd = Math.round(Number(row.price_cop) / 3900)
      }

      const composer = row.comp_id
        ? {
            id: row.comp_id,
            first_name: row.comp_first_name,
            last_name: row.comp_last_name,
            artistic_name: row.comp_artistic_name,
            slug: row.comp_slug,
            email: row.comp_email,
            region: row.comp_region,
            photo_url: row.comp_photo_url,
            bio_es: row.comp_bio_es,
            bio_en: row.comp_bio_en,
            status: row.comp_status,
          }
        : null

      return {
        id: row.id,
        title: row.title,
        slug: row.slug,
        composer_id: row.composer_id,
        genre: row.genre,
        difficulty: row.difficulty,
        description_es: row.description_es,
        description_en: row.description_en,
        pages_count: Number(row.pages_count) || 1,
        duration_approx: row.duration_approx,
        year_composition: row.year_composition,
        tonality: row.tonality,
        instrumentation: row.instrumentation,
        terms_accepted: row.terms_accepted,
        price_cop: Number(row.price_cop) || 0,
        price_usd: safeUsd,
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
        product_id: row.product_id,
        created_at: row.created_at,
        updated_at: row.updated_at,
        composer,
      }
    })

    return res.status(200).json({
      scores: enrichedScores,
      count,
    })
  } catch (error: any) {
    console.error("❌ [GET /store/scores] Error SQL, ejecutando respaldo ORM:", error.message)
    try {
      const scoreModuleService = req.scope.resolve(SCORE_MODULE)
      const composerModuleService = req.scope.resolve(COMPOSER_MODULE)
      const { composer_id, composer_email, status, limit = 100, offset = 0 } = req.query as Record<string, any>

      const candidateComposerIds = new Set<string>()
      if (composer_id && String(composer_id).trim()) {
        candidateComposerIds.add(String(composer_id).trim())
      }
      if (composer_email && String(composer_email).trim()) {
        const emailLower = String(composer_email).trim().toLowerCase()
        const allComps = await composerModuleService.listComposers({}, { take: 500 }).catch(() => [])
        for (const c of allComps || []) {
          if (c?.email && String(c.email).trim().toLowerCase() === emailLower && c.id) {
            candidateComposerIds.add(c.id)
          }
        }
      }

      const filters: Record<string, any> = {}
      if (candidateComposerIds.size > 0) {
        const idsArr = Array.from(candidateComposerIds)
        filters.composer_id = idsArr.length === 1 ? idsArr[0] : idsArr
        if (status && status !== "all" && status !== "todas") filters.status = String(status).toUpperCase()
      } else {
        filters.status = "APPROVED"
      }

      const [scores, count] = await scoreModuleService.listAndCountScores(filters, {
        take: Number(limit),
        skip: Number(offset),
        order: { created_at: "DESC" },
      })

      return res.status(200).json({ scores: scores || [], count: count || 0 })
    } catch (ormErr: any) {
      return res.status(500).json({
        message: "Error fetching catalog scores",
        error: ormErr.message || error.message,
      })
    }
  } finally {
    if (pgClient) await pgClient.end().catch(() => {})
  }
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    const scoreModuleService = req.scope.resolve(SCORE_MODULE)
    const composerModuleService = req.scope.resolve(COMPOSER_MODULE)

    const {
      title,
      composer_id,
      composer_email,
      composer_name,
      genre = "Pasillo",
      difficulty = "",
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

    // Asegurar columnas en PostgreSQL y resolver el compositor real por ID o email
    let finalComposerId = composer_id ? String(composer_id).trim() : ""
    let composerInfo: any = null

    let pgClient: Client | null = null
    try {
      pgClient = await connectPgClient()
      await ensureScoreColumns(pgClient)

      if (finalComposerId) {
        const cById = await pgClient.query("SELECT * FROM composer WHERE id = $1 LIMIT 1;", [finalComposerId])
        if (cById.rows.length > 0) {
          composerInfo = cById.rows[0]
          finalComposerId = composerInfo.id
        }
      }

      if (!composerInfo && composer_email && String(composer_email).trim()) {
        const cByEmail = await pgClient.query(
          "SELECT * FROM composer WHERE LOWER(email) = LOWER($1) LIMIT 1;",
          [String(composer_email).trim()]
        )
        if (cByEmail.rows.length > 0) {
          composerInfo = cByEmail.rows[0]
          finalComposerId = composerInfo.id
        }
      }
    } catch (pgErr: any) {
      console.warn("⚠️ [POST /store/scores] Consulta auxiliar PG omitida:", pgErr.message)
    } finally {
      if (pgClient) await pgClient.end().catch(() => {})
    }

    if (!composerInfo && composer_email && String(composer_email).trim()) {
      const emailLower = String(composer_email).trim().toLowerCase()
      const allComps = await composerModuleService.listComposers({}, { take: 500 }).catch(() => [])
      const match = (allComps || []).find(
        (c: any) => c?.email && String(c.email).trim().toLowerCase() === emailLower
      )
      if (match) {
        composerInfo = match
        finalComposerId = match.id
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

    // Traducción automática bidireccional (ES <-> EN) según el idioma en que escriba el compositor
    let finalDescriptionEs: string | null = null
    let finalDescriptionEn: string | null = (req.body as any)?.description_en || null
    if (description && String(description).trim()) {
      const pair = await resolveBilingualPair(String(description).trim(), null, finalDescriptionEn)
      finalDescriptionEs = pair.es
      finalDescriptionEn = pair.en
    }

    const resolvedPriceCop =
      price_cop !== undefined && price_cop !== null && String(price_cop).trim() !== ""
        ? Math.max(0, Number(price_cop))
        : 45000
    const resolvedPriceUsd =
      resolvedPriceCop === 0
        ? 0
        : price_usd !== undefined && price_usd !== null && String(price_usd).trim() !== ""
        ? Math.max(0, Number(price_usd))
        : 12

    const newScore = await scoreModuleService.createScores({
      title,
      slug,
      composer_id: finalComposerId,
      genre: (genre || "PASILLO") as any,
      difficulty: (difficulty || "INTERMEDIO") as any,
      price_cop: resolvedPriceCop,
      price_usd: resolvedPriceUsd,
      audio_sample_url: audio_preview_url || null,
      description_es: finalDescriptionEs,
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
