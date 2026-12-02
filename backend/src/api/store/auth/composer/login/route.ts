import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { COMPOSER_MODULE } from "../../../../../modules/composer"
import { generateSessionToken, verifyPassword } from "../../../../../lib/auth-security"
import { extractLanguage } from "../../../../../lib/resend-mailer"
import { connectPgClient } from "../../../../../lib/score-db-helper"
import { Client } from "pg"

export const AUTHENTICATE = false

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  try {
    const composerModuleService = req.scope.resolve(COMPOSER_MODULE)
    const { email, password } = (req.body as any) || {}
    const lang = extractLanguage(req)

    if (!email || !password) {
      return res.status(400).json({
        message: lang === "en" ? "Email and password are required" : "Email y contraseña son obligatorios",
      })
    }

    const normalizedEmail = email.trim().toLowerCase()

    // Consultar estado más reciente directamente en PostgreSQL (priorizando cuenta activa/aprobada)
    let composer: any = null
    let pgClient: Client | null = null
    try {
      pgClient = await connectPgClient()
      const pgRes = await pgClient.query(
        `SELECT c.*,
                b.bank_name, b.account_type, b.account_number, b.holder_name,
                b.document_type, b.document_number, b.bank_code
         FROM composer c
         LEFT JOIN composer_bank_account b ON b.composer_id = c.id
         WHERE LOWER(c.email) = LOWER($1)
         ORDER BY
           CASE
             WHEN c.status = 'APPROVED' THEN 0
             WHEN c.status NOT IN ('DEACTIVATED', 'SUSPENDED', 'BLOCKED') THEN 1
             ELSE 2
           END,
           c.updated_at DESC
         LIMIT 1;`,
        [normalizedEmail]
      )
      if (pgRes.rows.length > 0) {
        const row = pgRes.rows[0]
        composer = {
          ...row,
          bank_account: row.bank_name
            ? {
                bank_name: row.bank_name,
                account_type: row.account_type,
                account_number: row.account_number,
                holder_name: row.holder_name,
                document_type: row.document_type,
                document_number: row.document_number,
                bank_code: row.bank_code,
              }
            : null,
        }
      }
    } catch (pgErr: any) {
      console.warn("⚠️ [COMPOSER LOGIN] Fallback a ORM:", pgErr.message)
      const [composers] = await composerModuleService.listAndCountComposers(
        { email: normalizedEmail },
        { relations: ["bank_account"] }
      )
      if (composers && composers.length > 0) {
        composer =
          composers.find((c: any) => c.status === "APPROVED") ||
          composers.find((c: any) => c.status !== "DEACTIVATED") ||
          composers[0]
      }
    } finally {
      if (pgClient) await pgClient.end().catch(() => {})
    }

    if (!composer) {
      return res.status(401).json({
        message: lang === "en"
          ? "Incorrect email or password. Please verify your credentials."
          : "Correo o contraseña incorrectos. Por favor verifica tus credenciales.",
      })
    }

    // Validar contraseña criptográfica (pbkdf2 + salt)
    if (!composer.password_hash || !composer.salt) {
      return res.status(401).json({
        message: lang === "en"
          ? "This composer account does not have a configured password. Please use 'Forgot password' or register."
          : "Esta cuenta de compositor no tiene una contraseña configurada. Por favor utiliza 'Olvidé mi contraseña' o regístrate.",
      })
    }

    const isPasswordValid = verifyPassword(password, composer.password_hash, composer.salt)
    if (!isPasswordValid) {
      return res.status(401).json({
        message: lang === "en"
          ? "Incorrect email or password. Please verify your credentials."
          : "Correo o contraseña incorrectos. Por favor verifica tus credenciales.",
      })
    }

    // Las cuentas suspendidas o dadas de baja se bloquean
    if (composer.status === "SUSPENDED") {
      return res.status(403).json({
        message: lang === "en"
          ? "This composer account is currently suspended by administration."
          : "Esta cuenta de compositor se encuentra suspendida por administración.",
      })
    }

    if (composer.status === "DEACTIVATED") {
      return res.status(403).json({
        message: lang === "en"
          ? "This composer account has been deactivated and unpublished from the store. Please contact soporte@pianocolombia.com if you wish to reactivate it."
          : "Esta cuenta de compositor fue dada de baja y despublicada de la tienda. Si deseas reactivarla, escribe a soporte@pianocolombia.com.",
      })
    }

    const { remember_me } = (req.body as any) || {}
    const sessionDuration = remember_me ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
    const expires_at = Date.now() + sessionDuration

    const token = generateSessionToken({
      id: composer.id,
      email: composer.email,
      role: "composer",
    }, sessionDuration)

    return res.status(200).json({
      success: true,
      token,
      expires_at,
      composer: {
        id: composer.id,
        email: composer.email,
        first_name: composer.first_name,
        last_name: composer.last_name,
        artistic_name: composer.artistic_name || `${composer.first_name} ${composer.last_name}`,
        phone: composer.phone,
        region: composer.region,
        bio_es: composer.bio_es,
        bio_en: composer.bio_en,
        photo_url: composer.photo_url,
        status: composer.status,
        rejection_reason: composer.rejection_reason,
        bankAccount: composer.bank_account || null,
      },
    })
  } catch (error: any) {
    const lang = extractLanguage(req)
    console.error("❌ Error al autenticar compositor:", error)
    return res.status(500).json({
      message: lang === "en" ? "Error authenticating composer" : "Error al autenticar compositor",
      error: error.message,
    })
  }
}
