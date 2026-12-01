import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Client } from "pg"
import { getAdminAndModeratorEmailsFromDB } from "../../../../lib/admin-recipient-service"
import {
  sendEmail,
  generateComposerProfileUpdatedAdminNotificationHTML,
  generateComposerProfileSubmittedConfirmationHTML,
  extractLanguage,
  EMAIL_SUBJECTS,
  STOREFRONT_URL,
} from "../../../../lib/resend-mailer"

export const AUTHENTICATE = false

function getPgClient() {
  return new Client({
    connectionString: process.env.DATABASE_URL || "postgres://postgres:Colombia-93@localhost:5432/piano_colombia_db"
  })
}

async function ensureComposerColumns(client: Client) {
  try {
    await client.query(`
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS birth_date text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS death_date text;
      ALTER TABLE composer ADD COLUMN IF NOT EXISTS terms_accepted boolean DEFAULT false;
    `);
  } catch (err: any) {
    console.warn("⚠️ [ensureComposerColumns]:", err.message);
  }
}

// 1. GET: Consultar información completa del perfil del compositor
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const client = getPgClient()
  try {
    const { id, email } = req.query as Record<string, string>

    if (!id && !email) {
      return res.status(400).json({
        success: false,
        message: "Se requiere el 'id' o 'email' del compositor",
      })
    }

    await client.connect()
    await ensureComposerColumns(client)

    const query = `
      SELECT 
        c.id, c.first_name, c.last_name, c.artistic_name, c.slug, c.email, c.phone,
        c.region, c.era, c.bio_es, c.bio_en, c.photo_url, c.birth_date, c.death_date, c.terms_accepted,
        c.status, c.rejection_reason,
        c.approval_attempts, c.commission_percentage, c.created_at, c.updated_at, c.submitted_at,
        b.bank_name, b.account_type, b.account_number, b.holder_name,
        b.document_type, b.document_number, b.bank_code
      FROM composer c
      LEFT JOIN composer_bank_account b ON b.composer_id = c.id
      WHERE ${id ? "c.id = $1" : "LOWER(c.email) = LOWER($1)"}
      LIMIT 1;
    `
    const result = await client.query(query, [id || email])

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Compositor no encontrado",
      })
    }

    const row = result.rows[0]
    const composer = {
      id: row.id,
      first_name: row.first_name,
      last_name: row.last_name,
      artistic_name: row.artistic_name || `${row.first_name} ${row.last_name}`.trim(),
      slug: row.slug,
      email: row.email,
      phone: row.phone,
      region: row.region,
      era: row.era,
      bio_es: row.bio_es,
      bio_en: row.bio_en,
      birth_date: row.birth_date || "",
      death_date: row.death_date || "",
      terms_accepted: row.terms_accepted === true,
      photo_url: row.photo_url,
      status: row.status,
      rejection_reason: row.rejection_reason,
      approval_attempts: row.approval_attempts !== null ? Number(row.approval_attempts) : 0,
      submitted_at: row.submitted_at || null,
      has_submitted: row.status === "PENDING_APPROVAL" || row.status === "APPROVED" || (row.approval_attempts && Number(row.approval_attempts) > 0) || !!row.submitted_at,
      commission_percentage: row.commission_percentage !== null ? Number(row.commission_percentage) : null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      bank_account: row.bank_name ? {
        bank_name: row.bank_name,
        account_type: row.account_type,
        account_number: row.account_number,
        holder_name: row.holder_name,
        document_type: row.document_type,
        document_number: row.document_number,
        bank_code: row.bank_code,
      } : null,
    }

    return res.status(200).json({
      success: true,
      composer,
    })
  } catch (error: any) {
    console.error("❌ Error al obtener perfil de compositor:", error)
    return res.status(500).json({
      success: false,
      message: "Error al consultar perfil de compositor",
      error: error.message,
    })
  } finally {
    await client.end().catch(() => {})
  }
}

// 2. PUT: Actualizar perfil de compositor y datos bancarios (con opción submit_for_review)
export async function PUT(req: MedusaRequest, res: MedusaResponse) {
  const client = getPgClient()
  try {
    const {
      id,
      email,
      first_name,
      last_name,
      artistic_name,
      phone,
      region,
      bio_es,
      bio_en,
      photo_url,
      birth_date,
      death_date,
      terms_accepted,
      bank_account,
      submit_for_review,
    } = (req.body as any) || {}

    if (!id && !email) {
      return res.status(400).json({
        success: false,
        message: "Se requiere el 'id' o 'email' del compositor para actualizar su perfil",
      })
    }

    await client.connect()
    await ensureComposerColumns(client)

    // 1. Obtener ID y estado actual del compositor
    let composerId = id
    let findRes
    if (composerId) {
      findRes = await client.query("SELECT id, status, first_name, last_name, artistic_name, email, phone, region, approval_attempts FROM composer WHERE id = $1 LIMIT 1;", [composerId])
    } else {
      findRes = await client.query("SELECT id, status, first_name, last_name, artistic_name, email, phone, region, approval_attempts FROM composer WHERE LOWER(email) = LOWER($1) LIMIT 1;", [email])
    }

    if (findRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Compositor no encontrado" })
    }

    const currentComposer = findRes.rows[0]
    composerId = currentComposer.id
    const previousStatus = currentComposer.status || "PENDING_APPROVAL"

    // Si el compositor está bloqueado definitivamente o suspendido, prohibir ediciones
    if (previousStatus === "BLOCKED" || previousStatus === "SUSPENDED") {
      return res.status(403).json({
        success: false,
        message: "Tu cuenta de compositor ha sido bloqueada definitivamente por la administración de Piano Colombia. No es posible editar ni reenviar tu postulación.",
      })
    }

    const wasApproved = previousStatus === "APPROVED"

    // Auto-traducir biografía al inglés si el compositor solo la escribió en español
    let resolvedBioEn = bio_en
    if (bio_es && typeof bio_es === "string" && bio_es.trim() && (!bio_en || !String(bio_en).trim())) {
      try {
        const transUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=${encodeURIComponent(bio_es.trim())}`
        const transRes = await fetch(transUrl)
        if (transRes.ok) {
          const transJson: any = await transRes.json()
          if (Array.isArray(transJson) && Array.isArray(transJson[0])) {
            resolvedBioEn = transJson[0].map((s: any) => s[0]).join("")
          }
        }
      } catch (err: any) {
        console.warn("⚠️ [COMPOSER PROFILE] Auto-traducción de bio_es omitida:", err.message)
      }
    }

    // 2. Determinar nuevo estado si se envía a revisión
    let statusUpdateClause = ""
    const params: any[] = [
      first_name,
      last_name,
      artistic_name,
      phone,
      region,
      bio_es,
      resolvedBioEn,
      photo_url,
      birth_date !== undefined ? (birth_date || null) : null,
      birth_date !== undefined,
      death_date !== undefined ? (death_date || null) : null,
      death_date !== undefined,
      terms_accepted !== undefined ? !!terms_accepted : false,
      terms_accepted !== undefined,
      composerId,
    ]

    if (submit_for_review) {
      statusUpdateClause = ", status = 'PENDING_APPROVAL', rejection_reason = NULL, approval_attempts = COALESCE(approval_attempts, 0) + 1, submitted_at = NOW()"
    }

    const updateQuery = `
      UPDATE composer
      SET 
        first_name = COALESCE($1, first_name),
        last_name = COALESCE($2, last_name),
        artistic_name = COALESCE($3, artistic_name),
        phone = COALESCE($4, phone),
        region = COALESCE($5, region),
        bio_es = COALESCE($6, bio_es),
        bio_en = COALESCE($7, bio_en),
        photo_url = COALESCE(NULLIF($8, ''), photo_url),
        birth_date = CASE WHEN $10 = true THEN $9 ELSE birth_date END,
        death_date = CASE WHEN $12 = true THEN $11 ELSE death_date END,
        terms_accepted = CASE WHEN $14 = true THEN $13 ELSE terms_accepted END,
        updated_at = NOW()
        ${statusUpdateClause}
      WHERE id = $15
      RETURNING *;
    `
    const updatedComposerRes = await client.query(updateQuery, params)

    // 3. Si el perfil estaba APROBADO (Activo) y se envió a revisión:
    // Inactivar todas sus partituras en la tienda (cambiar status a 'IN_REVIEW')
    if (submit_for_review && wasApproved) {
      await client.query(
        "UPDATE score SET status = 'IN_REVIEW' WHERE composer_id = $1 AND status = 'APPROVED';",
        [composerId]
      )
      console.log(`⚠️ [COMPOSER INACTIVATED] Perfil activo del compositor ${composerId} fue editado. Partituras desactivadas temporalmente de la tienda.`)
    }

    // 4. Actualizar o insertar cuenta bancaria si se suministró
    if (bank_account) {
      const checkBankRes = await client.query(
        "SELECT id FROM composer_bank_account WHERE composer_id = $1 LIMIT 1;",
        [composerId]
      )

      if (checkBankRes.rows.length > 0) {
        await client.query(`
          UPDATE composer_bank_account
          SET 
            bank_name = COALESCE($1, bank_name),
            account_type = COALESCE($2, account_type),
            account_number = COALESCE($3, account_number),
            holder_name = COALESCE($4, holder_name),
            document_type = COALESCE($5, document_type),
            document_number = COALESCE($6, document_number),
            updated_at = NOW()
          WHERE composer_id = $7;
        `, [
          bank_account.bank_name,
          bank_account.account_type,
          bank_account.account_number,
          bank_account.holder_name,
          bank_account.document_type,
          bank_account.document_number,
          composerId,
        ])
      } else {
        const bankId = `cba_${Date.now().toString(36)}`
        await client.query(`
          INSERT INTO composer_bank_account (
            id, composer_id, bank_name, account_type, account_number, holder_name, document_type, document_number, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW());
        `, [
          bankId,
          composerId,
          bank_account.bank_name,
          bank_account.account_type,
          bank_account.account_number,
          bank_account.holder_name,
          bank_account.document_type,
          bank_account.document_number,
        ])
      }
    }

    const updatedRow = updatedComposerRes.rows[0]

    // 5. Notificar vía correo electrónico a TODOS los Administradores y Moderadores
    if (submit_for_review) {
      try {
        const lang = extractLanguage(req)
        const adminRecipients = await getAdminAndModeratorEmailsFromDB(req)
        const composerFullName = `${updatedRow.first_name || ""} ${updatedRow.last_name || ""}`.trim()
        const artisticName = updatedRow.artistic_name || composerFullName
        const currentAttempts = updatedRow.approval_attempts ? Number(updatedRow.approval_attempts) : 1

        console.log(`📧 Notificando reenvío de perfil a ${adminRecipients.length} administradores/moderadores (Intento #${currentAttempts}): ${adminRecipients.map(r => r.email).join(", ")}`)

        const sendPromises = adminRecipients.map((recipient) =>
          sendEmail({
            to: recipient.email,
            subject: `${EMAIL_SUBJECTS.adminProfileUpdated[lang](artisticName)} (${lang === "en" ? "Attempt" : "Intento"} #${currentAttempts})`,
            html: generateComposerProfileUpdatedAdminNotificationHTML({
              adminName: recipient.name,
              composerName: composerFullName,
              artisticName,
              email: updatedRow.email,
              phone: updatedRow.phone,
              region: updatedRow.region,
              previousStatus,
              wasApproved,
              approvalAttempts: currentAttempts,
              lang,
            }),
          })
        )

        const results = await Promise.allSettled(sendPromises)
        console.log(`✅ [NOTIFICACIONES ENVIADAS] Finalizado envío a ${results.length} destinatarios.`)

        // Enviar confirmación formal al correo del compositor
        if (updatedRow.email) {
          const composerLang = (updatedRow.preferred_language === "en" ? "en" : "es")
          sendEmail({
            to: updatedRow.email,
            subject: EMAIL_SUBJECTS.composerProfileSubmitted[composerLang],
            html: generateComposerProfileSubmittedConfirmationHTML({
              composerName: composerFullName,
              artisticName,
              dashboardUrl: `${STOREFRONT_URL}/compositor/dashboard/perfil`,
              lang: composerLang,
            }),
          }).catch((err) => console.warn(`Error enviando confirmación de revisión al compositor ${updatedRow.email}:`, err.message))
        }
      } catch (emailErr: any) {
        console.warn("⚠️ Advertencia notificando a los administradores por correo:", emailErr.message)
      }
    }

    // 6. Generar mensaje de respuesta según estado previo
    let message = "Perfil actualizado correctamente."
    if (submit_for_review) {
      if (wasApproved) {
        message = "Tu información fue enviada a revisión. Al haber modificado tu perfil activo, tu perfil y tus partituras registradas han sido desactivados temporalmente del catálogo público mientras un administrador de Piano Colombia valida los cambios."
      } else {
        message = "Tu información fue enviada exitosamente a revisión. Tu perfil se encuentra en espera de la aprobación por parte de un administrador de Piano Colombia para ser publicado en la tienda."
      }
    }

    return res.status(200).json({
      success: true,
      message,
      was_approved: wasApproved,
      previous_status: previousStatus,
      composer: {
        id: updatedRow.id,
        email: updatedRow.email,
        first_name: updatedRow.first_name,
        last_name: updatedRow.last_name,
        artistic_name: updatedRow.artistic_name,
        phone: updatedRow.phone,
        region: updatedRow.region,
        bio_es: updatedRow.bio_es,
        bio_en: updatedRow.bio_en,
        birth_date: updatedRow.birth_date || "",
        death_date: updatedRow.death_date || "",
        terms_accepted: updatedRow.terms_accepted === true,
        photo_url: updatedRow.photo_url,
        status: updatedRow.status,
        approval_attempts: updatedRow.approval_attempts !== null ? Number(updatedRow.approval_attempts) : 0,
        rejection_reason: updatedRow.rejection_reason,
        submitted_at: updatedRow.submitted_at || null,
        has_submitted: updatedRow.status === "PENDING_APPROVAL" || updatedRow.status === "APPROVED" || (updatedRow.approval_attempts && Number(updatedRow.approval_attempts) > 0) || !!updatedRow.submitted_at,
      }
    })
  } catch (error: any) {
    console.error("❌ Error al actualizar perfil de compositor:", error)
    return res.status(500).json({
      success: false,
      message: "Error al guardar perfil de compositor",
      error: error.message,
    })
  } finally {
    await client.end().catch(() => {})
  }
}
