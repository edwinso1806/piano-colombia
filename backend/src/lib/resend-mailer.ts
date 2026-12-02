import nodemailer from "nodemailer"

export type EmailLanguage = "es" | "en"

export const STOREFRONT_URL =
  process.env.STORE_URL ||
  process.env.NEXT_PUBLIC_STORE_URL ||
  process.env.NEXT_PUBLIC_STOREFRONT_URL ||
  "https://piano-colombia-nu.vercel.app"

interface MailPayload {
  to: string
  subject: string
  html: string
  bcc?: string[]
}

let smtpTransporter: any = null

export function getResendApiKey(): string {
  if (process.env.RESEND_API_KEY && !process.env.RESEND_API_KEY.startsWith("re_demo")) {
    return process.env.RESEND_API_KEY
  }
  if (process.env.SMTP_PASS && process.env.SMTP_PASS.startsWith("re_")) {
    return process.env.SMTP_PASS
  }
  return process.env.RESEND_API_KEY || ""
}

function getSmtpTransporter() {
  const host = process.env.SMTP_HOST || "smtp.resend.com"
  const port = parseInt(process.env.SMTP_PORT || "465", 10)
  const user = process.env.SMTP_USER || "resend"
  const pass = process.env.SMTP_PASS || getResendApiKey()
  const secure = port === 587 ? false : (process.env.SMTP_SECURE === "true" || port === 465)

  if (!host || !user || !pass) {
    return null
  }

  if (!smtpTransporter) {
    smtpTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user,
        pass,
      },
    })
  }

  return smtpTransporter
}

export async function sendEmail({ to, subject, html, bcc }: MailPayload) {
  const from = process.env.RESEND_FROM_EMAIL || process.env.SMTP_FROM || "Piano Colombia <notificaciones@pianocolombia.com>"
  const replyTo = process.env.SMTP_REPLY_TO || "Piano Colombia <soporte@pianocolombia.com>"
  const apiKey = getResendApiKey()

  console.log(`📤 [EMAIL DISPATCH] Intentando envío de correo a: ${to} | Asunto: "${subject}"`)

  // 1. Prioridad: Resend HTTPS REST API (Port 443 - Conexión directa HTTPS insensible a bloqueo de puertos SMTP)
  if (apiKey && !apiKey.startsWith("re_demo")) {
    try {
      const payload: Record<string, any> = {
        from,
        reply_to: replyTo,
        to: [to],
        subject,
        html,
      }
      if (bcc && bcc.length > 0) {
        payload.bcc = bcc
      }

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      })

      if (res.ok) {
        const data = await res.json()
        console.log(`✅ [Resend API] Correo entregado exitosamente a ${to} (ID: ${data.id}) | Asunto: "${subject}"`)
        return { success: true, id: data.id, provider: "resend" }
      } else {
        const err = await res.json().catch(() => ({ status: res.status }))
        console.warn(`⚠️ [Resend API] Error devuelto por Resend API para ${to}:`, err, "Intentando fallback SMTP...")
      }
    } catch (error: any) {
      console.warn(`⚠️ [Resend API] Error de conexión HTTPS con Resend API para ${to}:`, error.message, "Intentando fallback SMTP...")
    }
  }

  // 2. Fallback Secundario: Servidor SMTP con Nodemailer
  const transporter = getSmtpTransporter()
  if (transporter) {
    try {
      console.log(`📤 [SMTP Fallback] Intentando envío por SMTP a: ${to}`)
      const info = await transporter.sendMail({
        from,
        replyTo,
        to,
        bcc,
        subject,
        html,
      })
      console.log(`✅ [SMTP] Correo enviado y aceptado por servidor SMTP para ${to} (MessageID: ${info.messageId})`)
      return { success: true, messageId: info.messageId, provider: "smtp" }
    } catch (error: any) {
      console.error(`❌ [SMTP] Fallo también envío SMTP para ${to}:`, error.message)
    }
  }

  // 3. Fallback de desarrollo / simulación
  console.warn(`⚠️ [Email Fallback] No fue posible despachar a '${to}' mediante Resend API ni SMTP. Verifique credenciales.`)
  return { success: false, simulated: true, to, subject, provider: "simulation", error: "Fallo en Resend API y SMTP" }
}

/**
 * Extrae de forma inteligente el idioma solicitado ("es" | "en") a partir de una solicitud HTTP:
 * 1. Body: req.body?.lang o req.body?.language o req.body?.preferred_language
 * 2. Query: req.query?.lang o req.query?.language
 * 3. Headers: "x-language", "x-lang"
 * 4. Header estándar: "accept-language"
 */
export function extractLanguage(req?: any, fallback: EmailLanguage = "es"): EmailLanguage {
  if (!req) return fallback

  const bodyLang = req.body?.lang || req.body?.language || req.body?.preferred_language
  if (bodyLang === "en" || bodyLang === "es") return bodyLang

  const queryLang = req.query?.lang || req.query?.language
  if (queryLang === "en" || queryLang === "es") return queryLang

  const customHeader = req.headers?.["x-language"] || req.headers?.["x-lang"]
  if (customHeader === "en" || customHeader === "es") return customHeader

  const acceptLang = req.headers?.["accept-language"]
  if (typeof acceptLang === "string") {
    const lower = acceptLang.toLowerCase()
    if (lower.startsWith("en") || (lower.includes("en") && !lower.includes("es"))) {
      return "en"
    }
  }

  return fallback
}

/**
 * Catálogo bilingüe de asuntos de correo transaccionales
 */
export const EMAIL_SUBJECTS = {
  buyerPurchase: {
    es: (scoreTitle: string) => `🎹 Tu Partitura: "${scoreTitle}" ya está disponible para descarga`,
    en: (scoreTitle: string) => `🎹 Your Sheet Music: "${scoreTitle}" is ready for download`,
  },
  otpVerification: {
    es: (code: string) => `🔐 Tu código de verificación de Piano Colombia: ${code}`,
    en: (code: string) => `🔐 Your Piano Colombia verification code: ${code}`,
  },
  composerOtpVerification: {
    es: (code: string) => `🔐 Código de Verificación - Registro de Compositor Piano Colombia: ${code}`,
    en: (code: string) => `🔐 Verification Code - Piano Colombia Composer Registration: ${code}`,
  },
  passwordReset: {
    es: (code: string) => `🔑 Código OTP: ${code} - Restablecimiento de Contraseña Piano Colombia`,
    en: (code: string) => `🔑 OTP Code: ${code} - Password Reset Piano Colombia`,
  },
  passwordChanged: {
    es: "Tu contraseña ha sido actualizada - Piano Colombia",
    en: "Your password has been updated - Piano Colombia",
  },
  composerApproved: {
    es: "🎉 ¡Tu perfil de compositor ha sido aprobado en Piano Colombia!",
    en: "🎉 Your composer profile has been approved on Piano Colombia!",
  },
  composerRejected: {
    es: "⚠️ Observaciones a tu solicitud de Compositor - Piano Colombia",
    en: "⚠️ Information Review Required - Piano Colombia Composer Application",
  },
  composerBlocked: {
    es: "🚫 Notificación Oficial: Solicitud No Aceptada - Piano Colombia",
    en: "🚫 Official Notice: Application Declined - Piano Colombia",
  },
  scoreApproved: {
    es: (scoreTitle: string) => `🎉 ¡Tu Partitura "${scoreTitle}" ha sido Aprobada! - Piano Colombia`,
    en: (scoreTitle: string) => `🎉 Your Sheet Music "${scoreTitle}" has been Approved! - Piano Colombia`,
  },
  scoreRejected: {
    es: (scoreTitle: string) => `⚠️ Observaciones de Revisión en tu Partitura "${scoreTitle}" - Piano Colombia`,
    en: (scoreTitle: string) => `⚠️ Editorial Review Observations for "${scoreTitle}" - Piano Colombia`,
  },
  composerPayout: {
    es: (batchNumber: string) => `💰 [Piano Colombia] Liquidación de Regalías Procesada - ${batchNumber}`,
    en: (batchNumber: string) => `💰 [Piano Colombia] Royalty Payout Processed - ${batchNumber}`,
  },
  adminInvitation: {
    es: "🔐 Invitación a Consola Administrativa - Piano Colombia",
    en: "🔐 Invitation to Admin Console - Piano Colombia",
  },
  adminNewComposer: {
    es: (artisticName: string) => `🚨 Nueva Solicitud de Compositor Pendiente de Aprobación - ${artisticName}`,
    en: (artisticName: string) => `🚨 New Composer Application Pending Approval - ${artisticName}`,
  },
  adminProfileUpdated: {
    es: (artisticName: string) => `🚨 Modificación de Perfil de Compositor - ${artisticName}`,
    en: (artisticName: string) => `🚨 Composer Profile Modification - ${artisticName}`,
  },
  adminScoreSubmitted: {
    es: (scoreTitle: string) => `🎼 Nueva Partitura en Cola de Revisión: "${scoreTitle}"`,
    en: (scoreTitle: string) => `🎼 New Sheet Music in Review Queue: "${scoreTitle}"`,
  },
  adminScoreResubmitted: {
    es: (scoreTitle: string) => `🎼 Partitura Subsanada y Reenviada a Revisión: "${scoreTitle}"`,
    en: (scoreTitle: string) => `🎼 Corrected Sheet Music Resubmitted for Review: "${scoreTitle}"`,
  },
  welcomeCustomer: {
    es: "¡Bienvenido a Piano Colombia! Tu cuenta ha sido creada",
    en: "Welcome to Piano Colombia! Your account has been created",
  },
  composerScoreSold: {
    es: (scoreTitle: string) => `🎉 ¡Has vendido una partitura: "${scoreTitle}"! - Piano Colombia`,
    en: (scoreTitle: string) => `🎉 You sold a sheet music score: "${scoreTitle}"! - Piano Colombia`,
  },
  composerScoreSubmitted: {
    es: (scoreTitle: string) => `🎼 Tu partitura "${scoreTitle}" ha entrado a revisión técnica - Piano Colombia`,
    en: (scoreTitle: string) => `🎼 Your sheet music "${scoreTitle}" has entered technical review - Piano Colombia`,
  },
  composerProfileSubmitted: {
    es: "📋 Tu perfil de compositor ha sido enviado a revisión - Piano Colombia",
    en: "📋 Your composer profile has been submitted for review - Piano Colombia",
  },
  scoreUnpublishedByAdmin: {
    es: (scoreTitle: string) => `⚠️ Tu obra "${scoreTitle}" ha sido retirada de la tienda - Piano Colombia`,
    en: (scoreTitle: string) => `⚠️ Your score "${scoreTitle}" has been unpublished from the store - Piano Colombia`,
  },
  scoreUnpublishedByComposer: {
    es: (scoreTitle: string, composerName: string) => `📦 Obra retirada de la tienda por el autor: "${scoreTitle}" (${composerName})`,
    en: (scoreTitle: string, composerName: string) => `📦 Score unpublished from store by author: "${scoreTitle}" (${composerName})`,
  },
  scoreUnpublishedComposerConfirmation: {
    es: (scoreTitle: string) => `📦 Confirmación: Has retirado tu partitura "${scoreTitle}" de la tienda`,
    en: (scoreTitle: string) => `📦 Confirmation: You have unpublished "${scoreTitle}" from the store`,
  },
  composerDeactivatedByAdmin: {
    es: "⚠️ Tu cuenta de compositor ha sido dada de baja de la tienda - Piano Colombia",
    en: "⚠️ Your composer account has been deactivated from the store - Piano Colombia",
  },
  composerDeactivatedSelfConfirmation: {
    es: "📦 Confirmación: Has dado de baja tu cuenta de compositor - Piano Colombia",
    en: "📦 Confirmation: You have deactivated your composer account - Piano Colombia",
  },
  composerDeactivatedBySelfAdminAlert: {
    es: (composerName: string) => `📉 Baja voluntaria de cuenta de compositor: ${composerName}`,
    en: (composerName: string) => `📉 Voluntary composer account deactivation: ${composerName}`,
  },
}

// -------------------------------------------------------------------------------------------
// 1. COMPRA DE PARTITURA POR COMPRADOR (BUYER PURCHASE NOTIFICATION)
// -------------------------------------------------------------------------------------------
export function generateBuyerPurchaseHTML({
  buyerName,
  scoreTitle,
  composerName,
  downloadUrl,
  token,
  priceCop,
  lang = "es",
}: {
  buyerName: string
  scoreTitle: string
  composerName: string
  downloadUrl: string
  token: string
  priceCop: number
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const formattedPrice = `$${Number(priceCop).toLocaleString(isEn ? "en-US" : "es-CO")} COP`

  const texts = isEn
    ? {
        docTitle: "Your Sheet Music - Piano Colombia",
        badge: "Marketplace & Digital Sheet Music Archive",
        greeting: `Thank you for your purchase, ${buyerName}!`,
        intro: "Your payment via Wompi has been successfully approved. Your official sheet music in high-resolution PDF format is now ready for download with your <strong>personal legal license watermark</strong>.",
        pieceLabel: "🎼 Piece:",
        composerLabel: "🎹 Composer:",
        paidLabel: "💳 Amount Paid:",
        tokenLabel: "Download Token:",
        ctaButton: "📥 Download Watermarked PDF",
        legalNote: "This license is personal and non-transferable. It includes 1 authorized print copy for individual study or concert performance.",
        footer: "© 2026 Piano Colombia · Colombian Piano Heritage & Digital Repertoire",
      }
    : {
        docTitle: "Tu Partitura de Piano Colombia",
        badge: "Marketplace & Archivo Digital de Partituras",
        greeting: `¡Gracias por tu compra, ${buyerName}!`,
        intro: "Tu pago a través de Wompi ha sido aprobado exitosamente. Ya puedes descargar tu partitura oficial en formato PDF digital con tu <strong>licencia legal nominativa estampada</strong>.",
        pieceLabel: "🎼 Obra:",
        composerLabel: "🎹 Compositor:",
        paidLabel: "💳 Valor Pagado:",
        tokenLabel: "Token de Descarga:",
        ctaButton: "📥 Descargar Partitura PDF Firmada",
        legalNote: "Esta licencia es nominal e intransferible. Incluye 1 copia impresa autorizada para estudio o concierto.",
        footer: "© 2026 Piano Colombia · Obra, Patrimonio y Música Pianística Colombiana",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px;">
      <div style="text-align: center; border-bottom: 1px solid #f1f5f9; padding-bottom: 20px;">
        <h1 style="font-size: 20px; font-weight: 900; margin: 0; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 10px; text-transform: uppercase; color: #64748b; margin-top: 4px; font-weight: bold; letter-spacing: 1px;">${texts.badge}</p>
      </div>
      
      <div style="padding: 24px 0;">
        <h2 style="font-size: 18px; color: #111C2D; margin-top: 0;">${texts.greeting}</h2>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">${texts.intro}</p>
        
        <div style="background: #F0F3FF; border: 1px solid #dbeafe; border-radius: 12px; padding: 16px; margin: 20px 0; font-size: 12px;">
          <p style="margin: 4px 0; color: #0071BC; font-weight: bold;">${texts.pieceLabel} ${scoreTitle}</p>
          <p style="margin: 4px 0; color: #334155;">${texts.composerLabel} ${composerName}</p>
          <p style="margin: 4px 0; color: #334155;">${texts.paidLabel} ${formattedPrice}</p>
          <p style="margin: 4px 0; color: #64748b; font-family: monospace; font-size: 11px;">${texts.tokenLabel} ${token}</p>
        </div>

        <div style="text-align: center; margin: 24px 0 16px;">
          <a href="${downloadUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #FBB03B; color: #111C2D; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(251,176,59,0.35);">
            ${texts.ctaButton}
          </a>
        </div>

        <p style="font-size: 11px; color: #94a3b8; text-align: center; line-height: 1.5; margin-top: 20px;">
          ${texts.legalNote}
        </p>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 16px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 2. CÓDIGO OTP DE VERIFICACIÓN (OTP REGISTRATION / AUTH)
// -------------------------------------------------------------------------------------------
export function generateOtpEmailHTML({
  userName,
  otpCode,
  lang = "es",
}: {
  userName: string
  otpCode: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const texts = isEn
    ? {
        docTitle: "Verification Code - Piano Colombia",
        badge: "Sheet Music Archive & Publisher",
        heading: "Verify your email address",
        intro: `Hello <strong>${userName}</strong>, you are one step away from completing your account on Piano Colombia. Enter the following 6-digit security code on the verification screen:`,
        expiry: "⏱️ This code is valid for the next <strong>10 minutes</strong>. If you did not request this account, you can safely ignore this email.",
        footer: "© 2026 Piano Colombia · Security & User Authentication",
      }
    : {
        docTitle: "Código de Verificación - Piano Colombia",
        badge: "Archivo & Editorial de Partituras",
        heading: "Verifica tu correo electrónico",
        intro: `Hola <strong>${userName}</strong>, estás a un paso de crear tu cuenta en Piano Colombia. Ingresa el siguiente código de seguridad de 6 dígitos en la pantalla de registro:`,
        expiry: "⏱️ Este código es válido durante los próximos <strong>10 minutos</strong>. Si tú no solicitaste esta cuenta, puedes ignorar este mensaje de forma segura.",
        footer: "© 2026 Piano Colombia · Seguridad y Autenticación de Usuarios",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px;">
      <div style="text-align: center; border-bottom: 1px solid #f1f5f9; padding-bottom: 20px;">
        <h1 style="font-size: 20px; font-weight: 900; margin: 0; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 10px; text-transform: uppercase; color: #64748b; margin-top: 4px; font-weight: bold; letter-spacing: 1px;">${texts.badge}</p>
      </div>
      
      <div style="padding: 24px 0; text-align: center;">
        <div style="width: 56px; height: 56px; background-color: #F0F3FF; border-radius: 16px; margin: 0 auto 16px; line-height: 56px; font-size: 24px;">
          🔐
        </div>
        
        <h2 style="font-size: 18px; color: #111C2D; margin-top: 0;">${texts.heading}</h2>
        <p style="font-size: 13px; color: #475569; line-height: 1.6; max-width: 420px; margin: 0 auto 20px;">
          ${texts.intro}
        </p>
        
        <div style="background: #F0F3FF; border: 2px dashed #0071BC; border-radius: 14px; padding: 18px; margin: 24px auto; max-width: 280px; letter-spacing: 8px; font-size: 32px; font-weight: 900; color: #0071BC; font-family: monospace;">
          ${otpCode}
        </div>

        <p style="font-size: 11px; color: #64748b; margin-top: 20px; line-height: 1.5;">
          ${texts.expiry}
        </p>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 16px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 3. RECUPERACIÓN DE CONTRASEÑA (PASSWORD RESET OTP)
// -------------------------------------------------------------------------------------------
export function generatePasswordResetEmailHTML({
  userName,
  otpCode,
  role = "cliente",
  lang = "es",
}: {
  userName: string
  otpCode: string
  role?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const roleLabelEs = role === "composer" ? "Compositor" : role === "admin" ? "Administrador" : "Cliente"
  const roleLabelEn = role === "composer" ? "Composer" : role === "admin" ? "Administrator" : "Customer"

  const texts = isEn
    ? {
        docTitle: "Password Reset - Piano Colombia",
        badge: `Account Security · ${roleLabelEn}`,
        heading: "Reset your Password",
        intro: `Hello <strong>${userName}</strong>, we received a request to reset the password for your account on Piano Colombia. Enter the following 6-digit security code:`,
        expiry: "⏱️ This code will expire in <strong>10 minutes</strong>. If you did not make this request, you can safely ignore this email; your current password remains secure.",
        footer: "© 2026 Piano Colombia · Secure Sheet Music Platform",
      }
    : {
        docTitle: "Recuperación de Contraseña - Piano Colombia",
        badge: `Seguridad de Cuenta · ${roleLabelEs}`,
        heading: "Restablece tu Contraseña",
        intro: `Hola <strong>${userName}</strong>, hemos recibido una solicitud para cambiar la contraseña de tu cuenta en Piano Colombia. Ingresa este código de seguridad de 6 dígitos:`,
        expiry: "⏱️ Este código expirará en <strong>10 minutos</strong>. Si tú no realizaste esta solicitud, puedes ignorar este correo; tu contraseña actual permanecerá segura.",
        footer: "© 2026 Piano Colombia · Plataforma Segura de Partituras",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px;">
      <div style="text-align: center; border-bottom: 1px solid #f1f5f9; padding-bottom: 20px;">
        <h1 style="font-size: 20px; font-weight: 900; margin: 0; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 10px; text-transform: uppercase; color: #64748b; margin-top: 4px; font-weight: bold; letter-spacing: 1px;">${texts.badge}</p>
      </div>
      
      <div style="padding: 24px 0; text-align: center;">
        <div style="width: 56px; height: 56px; background-color: #FFF7ED; border-radius: 16px; margin: 0 auto 16px; line-height: 56px; font-size: 24px;">
          🔑
        </div>
        
        <h2 style="font-size: 18px; color: #111C2D; margin-top: 0;">${texts.heading}</h2>
        <p style="font-size: 13px; color: #475569; line-height: 1.6; max-width: 420px; margin: 0 auto 20px;">
          ${texts.intro}
        </p>
        
        <div style="background: #FFF7ED; border: 2px dashed #EA580C; border-radius: 14px; padding: 18px; margin: 24px auto; max-width: 280px; letter-spacing: 8px; font-size: 32px; font-weight: 900; color: #C2410C; font-family: monospace;">
          ${otpCode}
        </div>

        <p style="font-size: 11px; color: #64748b; margin-top: 20px; line-height: 1.5;">
          ${texts.expiry}
        </p>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 16px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 4. CONFIRMACIÓN DE CONTRASEÑA ACTUALIZADA (PASSWORD CHANGED)
// -------------------------------------------------------------------------------------------
export function generatePasswordChangedEmailHTML({
  userName,
  lang = "es",
}: {
  userName: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const texts = isEn
    ? {
        docTitle: "Password Updated - Piano Colombia",
        heading: "Your password has been changed",
        body: `Hello <strong>${userName}</strong>, we are letting you know that the password for your Piano Colombia account has been successfully modified.`,
        securityNote: "If you did not perform this action, please contact our support team immediately at <strong>soporte@pianocolombia.com</strong>.",
        footer: "© 2026 Piano Colombia · User Security & Authentication",
      }
    : {
        docTitle: "Contraseña Actualizada - Piano Colombia",
        heading: "Tu contraseña ha sido cambiada",
        body: `Hola <strong>${userName}</strong>, te informamos que la contraseña de tu cuenta en Piano Colombia ha sido modificada exitosamente.`,
        securityNote: "Si no reconoces esta acción, por favor ponte en contacto con nuestro equipo de soporte inmediatamente a <strong>soporte@pianocolombia.com</strong>.",
        footer: "© 2026 Piano Colombia · Seguridad y Autenticación de Usuarios",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px;">
      <div style="text-align: center; border-bottom: 1px solid #f1f5f9; padding-bottom: 20px;">
        <h1 style="font-size: 20px; font-weight: 900; margin: 0; color: #111C2D;">PIANO COLOMBIA</h1>
      </div>
      
      <div style="padding: 24px 0; text-align: center;">
        <div style="width: 56px; height: 56px; background-color: #ECFDF5; border-radius: 16px; margin: 0 auto 16px; line-height: 56px; font-size: 24px;">
          ✅
        </div>
        
        <h2 style="font-size: 18px; color: #111C2D; margin-top: 0;">${texts.heading}</h2>
        <p style="font-size: 13px; color: #475569; line-height: 1.6; max-width: 420px; margin: 0 auto 20px;">
          ${texts.body}
        </p>
        <p style="font-size: 12px; color: #64748b;">
          ${texts.securityNote}
        </p>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 16px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 5. COMPOSITOR APROBADO (COMPOSER APPROVED)
// -------------------------------------------------------------------------------------------
export function generateComposerApprovedHTML({
  composerName,
  artisticName,
  loginUrl = `${STOREFRONT_URL}/compositor/login`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  loginUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "🎉 Your composer profile has been approved on Piano Colombia!",
        badge: "Application Approved",
        platformTag: "Official Colombian Piano Music Platform",
        salutation: `Congratulations, Maestro ${name}! 🎹`,
        body: "We are pleased to inform you that the Piano Colombia curation and moderation team has reviewed and <strong>successfully approved</strong> your composer profile.",
        nextStepTitle: "✨ Next Step: Publishing Your Sheet Music",
        nextStepBody: "Please remember that for your official composer profile to become visible to the public in the Piano Colombia catalog, you must have at least <strong>one approved sheet music score</strong>. You can now access your author dashboard and upload your scores for technical review.",
        ctaButton: "🚀 Log into Composer Portal",
        footer: "© 2026 Piano Colombia · Preservation & Diffusion of Musical Heritage",
      }
    : {
        docTitle: "🎉 ¡Tu perfil ha sido aprobado en Piano Colombia!",
        badge: "Solicitud Aprobada",
        platformTag: "Plataforma Oficial de Música para Piano",
        salutation: `¡Felicitaciones, maestro(a) ${name}! 🎹`,
        body: "Nos complace informarte que el equipo de moderación y administración de <strong>Piano Colombia</strong> ha revisado y <strong>aprobado satisfactoriamente</strong> tu perfil de compositor.",
        nextStepTitle: "✨ Próximo paso: Publicación de tus Obras",
        nextStepBody: "Recuerda que para que tu perfil oficial de compositor sea visible al público en la tienda de <strong>Piano Colombia</strong>, debes tener al menos <strong>una partitura aprobada</strong>. Ya puedes ingresar a tu panel de autor y cargar tus obras para revisión técnica.",
        ctaButton: "🚀 Ingresar a mi Panel de Compositor",
        footer: "© 2026 Piano Colombia · Conservación y Difusión del Patrimonio Musical",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #ECFDF5; color: #047857; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 12px; color: #0071BC; margin: 0; font-weight: bold;">${texts.platformTag}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.body}
        </p>

        <div style="background: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 16px; padding: 20px; margin: 24px 0;">
          <h3 style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #15803D; margin-top: 0; margin-bottom: 8px; font-weight: 900;">
            ${texts.nextStepTitle}
          </h3>
          <p style="font-size: 12px; color: #166534; line-height: 1.5; margin: 0;">
            ${texts.nextStepBody}
          </p>
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${loginUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #FBB03B; color: #111C2D; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(251,176,59,0.3);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 6. OBSERVACIONES / RECHAZO TEMPORAL DE COMPOSITOR (COMPOSER REJECTED / REVIEW)
// -------------------------------------------------------------------------------------------
export function generateComposerRejectedHTML({
  composerName,
  artisticName,
  observations,
  dashboardUrl = `${STOREFRONT_URL}/compositor/dashboard/perfil`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  observations: string
  dashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "⚠️ Information Review Required - Piano Colombia Composer Application",
        badge: "Information Review Required",
        committee: "Moderation & Curation Committee",
        salutation: `Dear ${name},`,
        body: "Our curation team has reviewed your application to join the <strong>Piano Colombia</strong> authors catalog. In order for your application to be approved, please review and adjust the following details:",
        obsTitle: "📝 Moderator / Admin Observations:",
        resubmitBox: "<strong>🔄 You can re-submit your profile:</strong> Log into your profile dashboard, update the requested fields, and click <strong>\"Submit Profile for Review\"</strong>. Our administrators will be immediately notified to re-evaluate your profile.",
        ctaButton: "✏️ Update Information & Re-submit Profile",
        footer: "© 2026 Piano Colombia · Author Moderation Notification",
      }
    : {
        docTitle: "⚠️ Observaciones a tu solicitud de Compositor - Piano Colombia",
        badge: "Revisión de Información Requerida",
        committee: "Comité de Moderación y Curaduría",
        salutation: `Estimado(a) ${name},`,
        body: "El equipo de moderación ha revisado tu postulación para unirte al catálogo de autores de <strong>Piano Colombia</strong>. Para que tu solicitud pueda ser aprobada formalmente, requerimos que organices y ajustes la siguiente información:",
        obsTitle: "📝 Observaciones del Administrador / Moderador:",
        resubmitBox: "<strong>🔄 Puedes volver a postularte:</strong> Ingresa a tu panel de perfil, actualiza los campos señalados en las observaciones y haz clic en <strong>\"Enviar Perfil a Revisión\"</strong>. Tan pronto lo hagas, nuestros administradores y moderadores recibirán una notificación para reevaluar tu perfil.",
        ctaButton: "✏️ Corregir Información y Reenviar Perfil",
        footer: "© 2026 Piano Colombia · Notificación de Moderación de Autores",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #FFFBEB; color: #B45309; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 12px; color: #C1272D; margin: 0; font-weight: bold;">${texts.committee}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.body}
        </p>

        <div style="background: #FEF2F2; border: 1px solid #FECACA; border-radius: 16px; padding: 20px; margin: 24px 0;">
          <h3 style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #991B1B; margin-top: 0; margin-bottom: 10px; font-weight: 900;">
            ${texts.obsTitle}
          </h3>
          <div style="font-size: 13px; color: #7F1D1D; line-height: 1.6; font-style: italic; white-space: pre-line; background: #ffffff; padding: 14px; border-radius: 10px; border: 1px solid #FCA5A5;">
            "${observations || (isEn ? "Please review author photo, biography accuracy, or entered banking details." : "Por favor revisa la fotografía de autor, la precisión biográfica o los datos bancarios ingresados.")}"
          </div>
        </div>

        <div style="background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 14px; padding: 16px; margin: 20px 0; font-size: 12px; color: #1E40AF; line-height: 1.6;">
          ${texts.resubmitBox}
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${dashboardUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #0071BC; color: #ffffff; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,113,188,0.3);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 7. COMPOSITOR BLOQUEADO DEFINITIVAMENTE (COMPOSER BLOCKED)
// -------------------------------------------------------------------------------------------
export function generateComposerBlockedHTML({
  composerName,
  artisticName,
  reason,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  reason?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "Official Notice - Piano Colombia",
        badge: "Final Decision",
        directorate: "General Directorate of Curation & Moderation",
        salutation: `Dear ${name},`,
        body: "We inform you that following the review of your submissions, the <strong>Piano Colombia</strong> administration has made a final determination <strong>not to approve your application</strong> to join our authors catalog.",
        reasonTitle: "Reason for Final Determination:",
        defaultReason: "The maximum number of attempts allowed to meet editorial, curatorial, or documentation standards has been reached.",
        closing: "We appreciate your interest in Piano Colombia. Access to your composer account has been permanently disabled.",
        footer: "© 2026 Piano Colombia · Official Administration Notice",
      }
    : {
        docTitle: "Notificación Oficial - Piano Colombia",
        badge: "Resolución Definitiva",
        directorate: "Dirección General de Curaduría y Moderación",
        salutation: `Estimado(a) ${name},`,
        body: "Te informamos que tras evaluar tus solicitudes e intentos reiterados de postulación a la plataforma, la administración de <strong>Piano Colombia</strong> ha determinado <strong>no aceptar tu solicitud de forma definitiva</strong> para formar parte de nuestro catálogo de autores.",
        reasonTitle: "Motivo de la Decisión Definitiva:",
        defaultReason: "Se ha superado el límite de intentos permitidos para subsanar los requisitos curatoriales o documentales de la plataforma.",
        closing: "Agradecemos tu interés en Piano Colombia. El acceso a tu cuenta de compositor ha sido suspendido definitivamente.",
        footer: "© 2026 Piano Colombia · Notificación Oficial de Administración",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #FEE2E2; color: #991B1B; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 12px; color: #64748b; margin: 0; font-weight: bold;">${texts.directorate}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.body}
        </p>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 24px 0;">
          <h3 style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin-top: 0; margin-bottom: 10px; font-weight: 900;">
            ${texts.reasonTitle}
          </h3>
          <p style="font-size: 13px; color: #334155; line-height: 1.6; margin: 0; font-style: italic;">
            "${reason || texts.defaultReason}"
          </p>
        </div>

        <p style="font-size: 12px; color: #64748b; line-height: 1.6;">
          ${texts.closing}
        </p>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 8. PARTITURA APROBADA (SCORE APPROVED)
// -------------------------------------------------------------------------------------------
export function generateScoreApprovedHTML({
  composerName,
  artisticName,
  scoreTitle,
  storeUrl = `${STOREFRONT_URL}/tienda`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  scoreTitle: string
  storeUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: `Your Sheet Music has been Approved! - Piano Colombia`,
        badge: "🎉 Sheet Music Approved & Published",
        committee: "Editorial Board & Musicology",
        salutation: `Congratulations, ${name}!`,
        p1: `We are pleased to inform you that your piece <strong>"${scoreTitle}"</strong> has successfully passed our technical and musicological review.`,
        p2: "Your sheet music is now <strong>published and active in the Piano Colombia store catalog</strong>, with protected previews, ready to be purchased and studied by pianists worldwide.",
        ctaButton: "View in Store Catalog",
        footer: "© 2026 Piano Colombia · Diffusion & Preservation of Piano Repertoire",
      }
    : {
        docTitle: "¡Tu Partitura ha sido Aprobada! - Piano Colombia",
        badge: "🎉 Obra Aprobada & Publicada",
        committee: "Comité Editorial y Musicología",
        salutation: `¡Felicitaciones, ${name}!`,
        p1: `Nos complace informarte que tu obra <strong>"${scoreTitle}"</strong> ha superado con éxito la revisión técnica y musicológica.`,
        p2: "Tu partitura ya se encuentra <strong>publicada y visible en el catálogo de la tienda de Piano Colombia</strong>, con sus muestras protegidas y lista para ser adquirida por pianistas y estudiantes de todo el mundo.",
        ctaButton: "Ver Catálogo en la Tienda",
        footer: "© 2026 Piano Colombia · Difusión y Conservación del Repertorio Pianístico",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #ECFDF5; color: #065F46; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
        <p style="font-size: 12px; color: #64748b; margin: 0; font-weight: bold;">${texts.committee}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p1}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p2}
        </p>

        <div style="text-align: center; margin-top: 28px;">
          <a href="${storeUrl}" style="background-color: #10B981; color: #ffffff; padding: 14px 28px; font-size: 13px; font-weight: 900; text-decoration: none; border-radius: 12px; display: inline-block; text-transform: uppercase; letter-spacing: 0.5px;">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 9. OBSERVACIONES / RECHAZO DE PARTITURA (SCORE REJECTED / REVIEW)
// -------------------------------------------------------------------------------------------
export function generateScoreRejectedHTML({
  composerName,
  artisticName,
  scoreTitle,
  observations,
  dashboardUrl = `${STOREFRONT_URL}/compositor/dashboard/partituras`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  scoreTitle: string
  observations: string
  dashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "Editorial Observations - Piano Colombia",
        badge: "⚠️ Editorial Review Observations",
        committee: "Sheet Music Editorial Committee",
        salutation: `Dear ${name},`,
        p1: `Our editorial board reviewed your piece <strong>"${scoreTitle}"</strong> and identified elements requiring adjustment before approving store publication:`,
        obsTitle: "Moderator Observations:",
        defaultObs: "Please verify PDF engraving clarity, explicit key and meter signatures, and sequential measure numbers.",
        p2: "You can access your composer panel, adjust your score or metadata, and <strong>re-submit the sheet music for review</strong>. Once resolved, we will immediately process its publication.",
        ctaButton: "Go to Composer Dashboard",
        footer: "© 2026 Piano Colombia · Editorial Board",
      }
    : {
        docTitle: "Observaciones a tu Partitura - Piano Colombia",
        badge: "⚠️ Observaciones de Moderación",
        committee: "Comité Editorial de Partituras",
        salutation: `Estimado(a) ${name},`,
        p1: `El comité editorial revisó tu obra <strong>"${scoreTitle}"</strong> y ha identificado algunos puntos que requieren tu ajuste antes de autorizar su publicación en la tienda:`,
        obsTitle: "Observaciones del Moderador:",
        defaultObs: "Por favor verifica la legibilidad del PDF, la inclusión de armadura/compás claros o la correcta numeración de compases.",
        p2: "Puedes ingresar a tu panel de compositor, corregir tu archivo o información y <strong>volver a enviar la partitura a revisión</strong>. Una vez resueltas las observaciones, evaluaremos de inmediato su publicación.",
        ctaButton: "Ir al Panel de Compositor",
        footer: "© 2026 Piano Colombia · Mesa Editorial",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #FEF3C7; color: #92400E; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
        <p style="font-size: 12px; color: #64748b; margin: 0; font-weight: bold;">${texts.committee}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p1}
        </p>

        <div style="background: #FFFBEB; border: 1px solid #FDE68A; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #92400E; margin-top: 0; margin-bottom: 8px; font-weight: 900;">
            ${texts.obsTitle}
          </h3>
          <p style="font-size: 13px; color: #78350F; line-height: 1.6; margin: 0; font-style: italic;">
            "${observations || texts.defaultObs}"
          </p>
        </div>

        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p2}
        </p>

        <div style="text-align: center; margin-top: 28px;">
          <a href="${dashboardUrl}" style="background-color: #0071BC; color: #ffffff; padding: 14px 28px; font-size: 13px; font-weight: 900; text-decoration: none; border-radius: 12px; display: inline-block; text-transform: uppercase; letter-spacing: 0.5px;">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 10. LIQUIDACIÓN Y PAGO DE REGALÍAS A COMPOSITOR (COMPOSER PAYOUT NOTIFICATION)
// -------------------------------------------------------------------------------------------
export function generateComposerPayoutNotificationHTML({
  composerName,
  artisticName,
  batchNumber,
  amountNetCOP,
  amountGrossCOP,
  platformFeeCOP,
  commissionPercentage,
  commissionFixedCOP = 0,
  bankName,
  accountType,
  accountNumberMasked,
  wompiTransferId,
  salesCount,
  dashboardUrl = `${STOREFRONT_URL}/compositor/dashboard/pagos`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  batchNumber: string
  amountNetCOP: number
  amountGrossCOP: number
  platformFeeCOP: number
  commissionPercentage: number
  commissionFixedCOP?: number
  bankName: string
  accountType: string
  accountNumberMasked: string
  wompiTransferId: string
  salesCount: number
  dashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const formatCOP = (val: number) =>
    new Intl.NumberFormat(isEn ? "en-US" : "es-CO", {
      style: "currency",
      currency: "COP",
      maximumFractionDigits: 0,
    }).format(val || 0)

  const fixedFeeText = commissionFixedCOP > 0 ? (isEn ? ` + $${commissionFixedCOP.toLocaleString("es-CO")} fixed` : ` + $${commissionFixedCOP.toLocaleString("es-CO")} fijos`) : ""

  const texts = isEn
    ? {
        docTitle: "Royalty Payout Receipt - Piano Colombia",
        badge: "💰 Royalty Payout Processed",
        dept: "Treasury & Funds Disbursement",
        salutation: `Dear ${name},`,
        intro: "We are pleased to inform you that we have processed the royalty disbursement for the sales of your musical works on Piano Colombia.",
        netTitle: "Net Value Transferred",
        batchLabel: `Official Batch: ${batchNumber}`,
        detailsTitle: "Disbursement Breakdown",
        soldLabel: "Sheet Music Sold in Period:",
        soldValue: `${salesCount} score(s)`,
        grossLabel: "Total Gross Sales (100%):",
        feeLabel: `Platform Fee (${commissionPercentage}%${fixedFeeText}):`,
        netLabel: "Net to Your Account:",
        bankTitle: "🏦 Destination Bank Account:",
        accountNum: "Number:",
        transferRef: "Wompi Transfer Ref:",
        achNote: "Depending on your banking entity (ACH), funds may reflect immediately or within 1 business day. You can review your full history and download tax vouchers anytime.",
        ctaButton: "View My Payout Dashboard",
        footer: "© 2026 Piano Colombia · Royalties & Musician Payments · Support: soporte@pianocolombia.com",
      }
    : {
        docTitle: "Comprobante de Dispersión de Regalías - Piano Colombia",
        badge: "💰 Liquidación de Regalías Procesada",
        dept: "Tesorería & Dispersión de Fondos",
        salutation: `Estimado(a) ${name},`,
        intro: "Nos complace informarte que hemos procesado la dispersión de regalías por las ventas de tus obras musicales en la plataforma Piano Colombia.",
        netTitle: "Valor Neto Transferido",
        batchLabel: `Lote Oficial: ${batchNumber}`,
        detailsTitle: "Detalle de Liquidación",
        soldLabel: "Partituras Vendidas en el Corte:",
        soldValue: `${salesCount} obra(s)`,
        grossLabel: "Venta Bruta Total (100%):",
        feeLabel: `Comisión Plataforma (${commissionPercentage}%${fixedFeeText}):`,
        netLabel: "Neto a Tu Cuenta:",
        bankTitle: "🏦 Cuenta Destino de Transferencia:",
        accountNum: "Número:",
        transferRef: "Ref. Transferencia Wompi:",
        achNote: "Dependiendo de tu entidad bancaria (ACH), los fondos pueden reflejarse inmediatamente o en el transcurso del día hábil. Puedes consultar el histórico completo y descargar tus comprobantes en cualquier momento.",
        ctaButton: "Ver Mi Tablero de Pagos",
        footer: "© 2026 Piano Colombia · Pagos & Regalías Musicales · Soporte: soporte@pianocolombia.com",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #ECFDF5; color: #047857; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
        <p style="font-size: 12px; color: #64748b; margin: 0; font-weight: bold;">${texts.dept}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.intro}
        </p>

        <!-- Monto Principal -->
        <div style="background: linear-gradient(135deg, #0071BC 0%, #005996 100%); border-radius: 16px; padding: 24px; text-align: center; color: #ffffff; margin: 20px 0;">
          <span style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; opacity: 0.9;">
            ${texts.netTitle}
          </span>
          <div style="font-size: 32px; font-weight: 900; margin: 8px 0 4px; font-family: monospace;">
            ${formatCOP(amountNetCOP)} COP
          </div>
          <span style="font-size: 11px; opacity: 0.85;">
            ${texts.batchLabel}
          </span>
        </div>

        <!-- Desglose Financiero -->
        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin-top: 0; margin-bottom: 12px; font-weight: 900;">
            ${texts.detailsTitle}
          </h3>
          <table style="width: 100%; font-size: 12px; border-collapse: collapse;">
            <tr>
              <td style="padding: 6px 0; color: #64748B;">${texts.soldLabel}</td>
              <td style="padding: 6px 0; text-align: right; font-weight: bold; color: #111C2D;">${texts.soldValue}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748B;">${texts.grossLabel}</td>
              <td style="padding: 6px 0; text-align: right; font-weight: bold; color: #111C2D;">${formatCOP(amountGrossCOP)} COP</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748B;">${texts.feeLabel}</td>
              <td style="padding: 6px 0; text-align: right; font-weight: bold; color: #C1272D;">-${formatCOP(platformFeeCOP)} COP</td>
            </tr>
            <tr style="border-top: 1px solid #CBD5E1;">
              <td style="padding: 8px 0; font-weight: bold; color: #111C2D;">${texts.netLabel}</td>
              <td style="padding: 8px 0; text-align: right; font-weight: 900; color: #047857; font-size: 13px;">${formatCOP(amountNetCOP)} COP</td>
            </tr>
          </table>
        </div>

        <!-- Datos de Destino -->
        <div style="background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 16px; padding: 16px; margin: 20px 0; font-size: 12px;">
          <div style="font-weight: bold; color: #1E40AF; margin-bottom: 6px;">
            ${texts.bankTitle}
          </div>
          <div style="color: #1E3A8A; line-height: 1.5;">
            <strong>${bankName}</strong> (${accountType})<br>
            ${texts.accountNum} <span style="font-family: monospace;">${accountNumberMasked}</span><br>
            ${texts.transferRef} <span style="font-family: monospace; font-size: 11px;">${wompiTransferId}</span>
          </div>
        </div>

        <p style="font-size: 12px; color: #64748b; line-height: 1.5;">
          ${texts.achNote}
        </p>

        <div style="text-align: center; margin-top: 28px;">
          <a href="${dashboardUrl}" style="background-color: #0071BC; color: #ffffff; padding: 14px 28px; font-size: 13px; font-weight: 900; text-decoration: none; border-radius: 12px; display: inline-block; text-transform: uppercase; letter-spacing: 0.5px;">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 11. INVITACIÓN A ADMINISTRADOR / COLABORADOR (ADMIN USER INVITATION)
// -------------------------------------------------------------------------------------------
export function generateNewAdminUserInvitationHTML({
  userName,
  userEmail,
  roleName,
  permissions,
  createdByName,
  activationToken,
  lang = "es",
}: {
  userName: string
  userEmail: string
  roleName: string
  permissions: string[]
  createdByName?: string
  activationToken?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const activationUrl = activationToken
    ? `${STOREFRONT_URL}/admin/activar-cuenta?email=${encodeURIComponent(userEmail)}&token=${encodeURIComponent(activationToken)}`
    : `${STOREFRONT_URL}/admin/activar-cuenta?email=${encodeURIComponent(userEmail)}`

  const texts = isEn
    ? {
        docTitle: "🔐 Invitation to Admin Console - Piano Colombia",
        badge: "RBAC Security & Access Control",
        subtitle: "Admin Console Invitation",
        salutation: `Hello, ${userName},`,
        body: `We notify you that <strong>${createdByName || "the Super Admin Team"}</strong> has provisioned a user account for you on the <strong>Piano Colombia</strong> administration console.`,
        detailsTitle: "🔑 Admin Account Details",
        userLabel: "User:",
        emailLabel: "Work Email:",
        roleLabel: "Assigned Role:",
        permsLabel: "Assigned permissions:",
        stepsTitle: "🔒 Secure Activation Process (OTP):",
        step1: "1. Click the button below <strong>\"Activate Account & Set Password\"</strong>.",
        step2: "2. Your token will be validated and a <strong>6-digit OTP code</strong> will be sent to your email to verify your identity.",
        step3: "3. Enter the code and set your private personal password.",
        ctaButton: "🔑 Activate Account & Set Secure Password",
        footer: "© 2026 Piano Colombia · RBAC Security & User Management",
      }
    : {
        docTitle: "🔐 Invitación a Consola Administrativa - Piano Colombia",
        badge: "Seguridad & Control de Acceso RBAC",
        subtitle: "Invitación a la Consola Administrativa",
        salutation: `Hola, ${userName},`,
        body: `Te informamos que <strong>${createdByName || "el equipo de Super Administración"}</strong> te ha creado un usuario con perfil institucional en la consola administrativa de <strong>Piano Colombia</strong>.`,
        detailsTitle: "🔑 Detalles de tu Cuenta Administrativa",
        userLabel: "Usuario:",
        emailLabel: "Correo Corporativo:",
        roleLabel: "Rol Asignado:",
        permsLabel: "Permisos asignados:",
        stepsTitle: "🔒 Proceso de Activación Segura (OTP):",
        step1: "1. Haz clic en el botón inferior <strong>\"Activar Cuenta y Definir Contraseña\"</strong>.",
        step2: "2. Se validará tu enlace criptográfico y se enviará un <strong>código OTP de 6 dígitos</strong> a tu correo para validar tu identidad.",
        step3: "3. Ingresa el código recibido y define tu contraseña personal privada para ingresar a la consola.",
        ctaButton: "🔑 Activar Cuenta y Definir Contraseña Segura",
        footer: "© 2026 Piano Colombia · Control de Usuarios y Seguridad RBAC",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #EFF6FF; color: #1E40AF; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 22px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">${texts.subtitle}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 14px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.body}
        </p>

        <div style="background: #F0F3FF; border: 1px solid #CBD5E1; border-radius: 16px; padding: 20px; margin: 24px 0;">
          <h3 style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #0071BC; margin-top: 0; margin-bottom: 12px; font-weight: 900; border-bottom: 1px solid #E2E8F0; padding-bottom: 8px;">
            ${texts.detailsTitle}
          </h3>

          <table style="width: 100%; border-collapse: collapse; font-size: 12px; color: #111C2D;">
            <tr>
              <td style="padding: 6px 0; font-weight: bold; width: 45%; color: #475569;">${texts.userLabel}</td>
              <td style="padding: 6px 0; font-weight: 800;">${userName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.emailLabel}</td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: bold; color: #0071BC;">${userEmail}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.roleLabel}</td>
              <td style="padding: 6px 0; font-weight: 800; color: #C1272D;">${roleName}</td>
            </tr>
          </table>

          <div style="margin-top: 14px; padding-top: 12px; border-top: 1px dashed #CBD5E1;">
            <p style="margin: 0 0 6px; font-size: 11px; font-weight: bold; color: #475569;">${texts.permsLabel}</p>
            <div style="font-size: 11px; color: #334155; line-height: 1.5;">
              ${permissions.map((p) => `• ${p}`).join("<br/>")}
            </div>
          </div>
        </div>

        <div style="background: #EFF6FF; border: 1px solid #93C5FD; border-radius: 14px; padding: 16px; margin: 20px 0; font-size: 12px; color: #1E3A8A; line-height: 1.6;">
          <strong style="display: block; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px; font-size: 11px; color: #1E40AF;">${texts.stepsTitle}</strong>
          ${texts.step1}<br/>
          ${texts.step2}<br/>
          ${texts.step3}
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${activationUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #0071BC; color: #ffffff; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,113,188,0.3);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 12. NOTIFICACIÓN A ADMINS: NUEVO COMPOSITOR REGISTRADO (NEW COMPOSER SIGNUP)
// -------------------------------------------------------------------------------------------
export function generateNewComposerAdminNotificationHTML({
  adminName,
  composerName,
  artisticName,
  email,
  phone,
  region,
  documentType,
  documentNumber,
  bankName,
  accountType,
  accountNumber,
  lang = "es",
}: {
  adminName: string
  composerName: string
  artisticName: string
  email: string
  phone?: string
  region?: string
  documentType?: string
  documentNumber?: string
  bankName?: string
  accountType?: string
  accountNumber?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const texts = isEn
    ? {
        docTitle: "🚨 New Composer Application Pending - Piano Colombia",
        badge: "Moderation & RBAC Administration Module",
        subtitle: "Automatic Notification: New Pending Application",
        salutation: `Dear ${adminName},`,
        body: "A new composer has verified their email and completed application to join the official catalog of <strong>Piano Colombia</strong>. Their profile is in status <strong>PENDING_APPROVAL</strong>.",
        cardTitle: "📋 Application Technical Sheet",
        legalName: "Legal Full Name:",
        artisticNameLabel: "Artistic Name / Signature:",
        verifiedEmail: "Verified Email:",
        phoneLabel: "Phone:",
        regionLabel: "Location:",
        docLabel: "ID Document:",
        bankLabel: "Royalty Account:",
        ctaButton: "👉 Go to Composer Approval Module",
        footer: "© 2026 Piano Colombia · Security & Administrative Control Notification",
      }
    : {
        docTitle: "🚨 Nueva Solicitud de Compositor Pendiente - Piano Colombia",
        badge: "Módulo de Moderación & Administración RBAC",
        subtitle: "Notificación Automática de Nueva Solicitud Pendiente",
        salutation: `Estimado/a ${adminName},`,
        body: "Un nuevo maestro ha verificado su correo electrónico y completado la postulación para unirse al catálogo oficial de autores de <strong>Piano Colombia</strong>. Su perfil se encuentra en estado <strong>PENDIENTE DE APROBACIÓN</strong> (<code>PENDING_APPROVAL</code>).",
        cardTitle: "📋 Ficha Técnica de la Solicitud",
        legalName: "Nombre Completo Legal:",
        artisticNameLabel: "Nombre Artístico / Firma:",
        verifiedEmail: "Correo Verificado:",
        phoneLabel: "Teléfono Celular:",
        regionLabel: "Ubicación Geográfica:",
        docLabel: "Documento de Identidad:",
        bankLabel: "Cuenta para Regalías:",
        ctaButton: "👉 Ir al Módulo de Aprobación de Compositores",
        footer: "© 2026 Piano Colombia · Notificación de Seguridad & Control Administrativo",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #FEF3C7; color: #92400E; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 22px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">${texts.subtitle}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 14px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.body}
        </p>

        <div style="background: #F0F3FF; border: 1px solid #CBD5E1; border-radius: 16px; padding: 20px; margin: 24px 0;">
          <h3 style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #0071BC; margin-top: 0; margin-bottom: 12px; font-weight: 900; border-bottom: 1px solid #E2E8F0; padding-bottom: 8px;">
            ${texts.cardTitle}
          </h3>

          <table style="width: 100%; border-collapse: collapse; font-size: 12px; color: #111C2D;">
            <tr>
              <td style="padding: 6px 0; font-weight: bold; width: 40%; color: #475569;">${texts.legalName}</td>
              <td style="padding: 6px 0; font-weight: 800;">${composerName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.artisticNameLabel}</td>
              <td style="padding: 6px 0; font-weight: 800; color: #0071BC;">${artisticName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.verifiedEmail}</td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: bold;">${email}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.phoneLabel}</td>
              <td style="padding: 6px 0;">${phone || "—"}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.regionLabel}</td>
              <td style="padding: 6px 0;">${region || "—"}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.docLabel}</td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: bold;">${documentType || "CC"} ${documentNumber || "—"}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.bankLabel}</td>
              <td style="padding: 6px 0; font-family: monospace;">${bankName || "Bancolombia"} (${accountType || "AHORROS"} ${accountNumber || ""})</td>
            </tr>
          </table>
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${STOREFRONT_URL}/admin/compositores" target="_blank" style="display: inline-block; padding: 14px 28px; background: #FBB03B; color: #111C2D; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(251,176,59,0.3);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 13. NOTIFICACIÓN A ADMINS: PERFIL DE COMPOSITOR MODIFICADO (COMPOSER PROFILE UPDATED)
// -------------------------------------------------------------------------------------------
export function generateComposerProfileUpdatedAdminNotificationHTML({
  adminName,
  composerName,
  artisticName,
  email,
  phone,
  region,
  previousStatus,
  wasApproved,
  approvalAttempts,
  lang = "es",
}: {
  adminName: string
  composerName: string
  artisticName: string
  email: string
  phone?: string
  region?: string
  previousStatus: string
  wasApproved: boolean
  approvalAttempts?: number
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const texts = isEn
    ? {
        docTitle: "🚨 Composer Profile Modification - Piano Colombia",
        badgeApproved: "⚠️ Active Profile Modified • Sheet Music Inactivated",
        badgePending: `Moderation & Review Module • Attempt #${approvalAttempts || 1}`,
        subtitle: "Composer Profile Update Alert",
        salutation: `Dear ${adminName},`,
        body: `The composer <strong>${artisticName}</strong> (${composerName}) has modified profile information (photo, biography, or data) and submitted it for technical review.`,
        actionsTitle: "⚠️ Automatic actions applied to the store:",
        action1: "The composer profile changed from APPROVED to PENDING_APPROVAL.",
        action2: "All associated sheet music scores were inactivated from the public catalog pending validation.",
        detailsTitle: "📋 Composer Information",
        legalName: "Legal Full Name:",
        artisticNameLabel: "Artistic Name / Signature:",
        emailLabel: "Email:",
        attemptsLabel: "Submission Attempt:",
        prevStatusLabel: "Previous Status:",
        phoneLabel: "Phone:",
        regionLabel: "Location:",
        ctaButton: "👉 Review & Moderate Profile in Admin Console",
        footer: "© 2026 Piano Colombia · Author Moderation Notification",
      }
    : {
        docTitle: "🚨 Modificación de Perfil de Compositor - Piano Colombia",
        badgeApproved: "⚠️ Perfil Activo Modificado • Inactivación de Obras",
        badgePending: `Módulo de Moderación & Revisión • Intento #${approvalAttempts || 1}`,
        subtitle: "Alerta de Actualización de Perfil de Autor",
        salutation: `Estimado/a ${adminName},`,
        body: `El compositor <strong>${artisticName}</strong> (${composerName}) ha realizado modificaciones en su información de perfil (fotografía, biografía o datos institucionales) y las ha enviado a revisión técnica.`,
        actionsTitle: "⚠️ Acciones automáticas aplicadas en la tienda:",
        action1: "El perfil del compositor cambió de APPROVED a PENDING_APPROVAL.",
        action2: "Todas sus partituras fueron inactivadas del catálogo público hasta que un administrador valide y apruebe las modificaciones.",
        detailsTitle: "📋 Datos del Compositor",
        legalName: "Nombre Completo Legal:",
        artisticNameLabel: "Nombre Artístico / Firma:",
        emailLabel: "Correo Electrónico:",
        attemptsLabel: "Número de Intentos de Envío:",
        prevStatusLabel: "Estado Anterior:",
        phoneLabel: "Teléfono:",
        regionLabel: "Ubicación:",
        ctaButton: "👉 Revisar y Aprobar Perfil en Consola Admin",
        footer: "© 2026 Piano Colombia · Notificación de Moderación de Autores",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: ${wasApproved ? "#FEE2E2" : "#FEF3C7"}; color: ${wasApproved ? "#991B1B" : "#92400E"}; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${wasApproved ? texts.badgeApproved : texts.badgePending}
        </span>
        <h1 style="font-size: 22px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">${texts.subtitle}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 14px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.body}
        </p>

        ${
          wasApproved
            ? `
        <div style="background: #FEF2F2; border: 1px solid #FCA5A5; border-radius: 14px; padding: 16px; margin: 20px 0; font-size: 12px; color: #991B1B;">
          <p style="margin: 0; font-weight: 800; text-transform: uppercase; font-size: 11px; letter-spacing: 0.5px;">${texts.actionsTitle}</p>
          <ul style="margin: 8px 0 0 18px; padding: 0; line-height: 1.6;">
            <li>${texts.action1}</li>
            <li><strong>${texts.action2}</strong></li>
          </ul>
        </div>
        `
            : ""
        }

        <div style="background: #F0F3FF; border: 1px solid #CBD5E1; border-radius: 16px; padding: 20px; margin: 24px 0;">
          <h3 style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #0071BC; margin-top: 0; margin-bottom: 12px; font-weight: 900; border-bottom: 1px solid #E2E8F0; padding-bottom: 8px;">
            ${texts.detailsTitle}
          </h3>

          <table style="width: 100%; border-collapse: collapse; font-size: 12px; color: #111C2D;">
            <tr>
              <td style="padding: 6px 0; font-weight: bold; width: 40%; color: #475569;">${texts.legalName}</td>
              <td style="padding: 6px 0; font-weight: 800;">${composerName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.artisticNameLabel}</td>
              <td style="padding: 6px 0; font-weight: 800; color: #0071BC;">${artisticName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.emailLabel}</td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: bold;">${email}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.attemptsLabel}</td>
              <td style="padding: 6px 0; font-weight: 900; color: #C1272D;">#${approvalAttempts || 1}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.prevStatusLabel}</td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: bold; color: ${wasApproved ? "#15803D" : "#B45309"};">${previousStatus}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.phoneLabel}</td>
              <td style="padding: 6px 0;">${phone || "—"}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #475569;">${texts.regionLabel}</td>
              <td style="padding: 6px 0;">${region || "—"}</td>
            </tr>
          </table>
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${STOREFRONT_URL}/admin/compositores" target="_blank" style="display: inline-block; padding: 14px 28px; background: #FBB03B; color: #111C2D; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(251,176,59,0.3);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 14. NOTIFICACIÓN A ADMINS: NUEVA PARTITURA CARGADA (SCORE SUBMITTED)
// -------------------------------------------------------------------------------------------
export function generateScoreSubmittedAdminNotificationHTML({
  adminName,
  composerName,
  artisticName,
  scoreTitle,
  genre,
  difficulty,
  priceCop,
  adminDashboardUrl = `${STOREFRONT_URL}/admin/partituras`,
  lang = "es",
}: {
  adminName?: string
  composerName: string
  artisticName?: string
  scoreTitle: string
  genre?: string
  difficulty?: string
  priceCop?: number
  adminDashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const author = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "New Sheet Music in Review Queue - Piano Colombia",
        badge: "🎼 Editorial & Review Desk",
        subtitle: "Moderator & Administrator Notification",
        salutation: `Hello, ${adminName || "Moderation Team"},`,
        body: `Composer <strong>${author}</strong> has uploaded a new work for technical and musicological review.`,
        sheetTitle: "Score Details:",
        titleLabel: "Piece Title:",
        composerLabel: "Composer:",
        genreLabel: "Category / Genre:",
        diffLabel: "Difficulty Level:",
        priceLabel: "Suggested Price:",
        ctaButton: "Inspect & Moderate Sheet Music",
        footer: "© 2026 Piano Colombia · Editorial Curation Platform",
      }
    : {
        docTitle: "Nueva Partitura en Cola de Revisión - Piano Colombia",
        badge: "🎼 Mesa de Curaduría & Revisión",
        subtitle: "Notificación a Moderadores y Administradores",
        salutation: `Hola, ${adminName || "Equipo de Moderación"},`,
        body: `El compositor <strong>${author}</strong> ha subido una obra para revisión técnica y musical.`,
        sheetTitle: "Ficha de la Partitura:",
        titleLabel: "Título de la Obra:",
        composerLabel: "Compositor:",
        genreLabel: "Categoría / Género:",
        diffLabel: "Nivel de Dificultad:",
        priceLabel: "Precio Sugerido:",
        ctaButton: "Inspeccionar y Moderar Partitura",
        footer: "© 2026 Piano Colombia · Plataforma de Curaduría Editorial",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #FEF3C7; color: #92400E; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
        <p style="font-size: 12px; color: #64748b; margin: 0; font-weight: bold;">${texts.subtitle}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.body}
        </p>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 14px; color: #111C2D; margin-top: 0; margin-bottom: 12px; font-weight: 900;">
            ${texts.sheetTitle}
          </h3>
          <ul style="margin: 0; padding-left: 18px; font-size: 13px; color: #334155; line-height: 1.8;">
            <li><strong>${texts.titleLabel}</strong> ${scoreTitle}</li>
            <li><strong>${texts.composerLabel}</strong> ${author}</li>
            <li><strong>${texts.genreLabel}</strong> ${genre || "Piano Solo"}</li>
            <li><strong>${texts.diffLabel}</strong> ${difficulty || "Intermedio"}</li>
            <li><strong>${texts.priceLabel}</strong> $${(priceCop || 0).toLocaleString(isEn ? "en-US" : "es-CO")} COP</li>
          </ul>
        </div>

        <div style="text-align: center; margin-top: 28px;">
          <a href="${adminDashboardUrl}" style="background-color: #0071BC; color: #ffffff; padding: 14px 28px; font-size: 13px; font-weight: 900; text-decoration: none; border-radius: 12px; display: inline-block; text-transform: uppercase; letter-spacing: 0.5px;">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 15. BIENVENIDA A CLIENTE (WELCOME CUSTOMER ACCOUNT)
// -------------------------------------------------------------------------------------------
export function generateWelcomeEmailHTML({
  userName,
  catalogUrl = `${STOREFRONT_URL}/tienda`,
  lang = "es",
}: {
  userName: string
  catalogUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const texts = isEn
    ? {
        docTitle: "Welcome to Piano Colombia!",
        badge: "Digital Sheet Music Archive",
        salutation: `Welcome, ${userName}! 🎹`,
        body: "Your Piano Colombia account has been successfully created. You can now explore our curated catalog of Colombian piano works, save favorites, and purchase official licensed digital editions.",
        ctaButton: "Explore Sheet Music Catalog",
        footer: "© 2026 Piano Colombia · Colombian Piano Heritage & Academic Publishing",
      }
    : {
        docTitle: "¡Bienvenido a Piano Colombia!",
        badge: "Archivo Digital de Partituras",
        salutation: `¡Bienvenido/a, ${userName}! 🎹`,
        body: "Tu cuenta en Piano Colombia ha sido creada exitosamente. Ya puedes explorar nuestro catálogo curado de música pianística colombiana, guardar favoritos y adquirir licencias oficiales digitales con descarga protegida.",
        ctaButton: "Explorar Catálogo de Partituras",
        footer: "© 2026 Piano Colombia · Patrimonio Pianístico Colombiano & Edición Académica",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 540px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05); text-align: center;">
      <h1 style="font-size: 22px; font-weight: 900; margin-top: 0; color: #111C2D;">PIANO COLOMBIA</h1>
      <p style="font-size: 10px; text-transform: uppercase; color: #64748b; margin-top: 4px; font-weight: bold; letter-spacing: 1px;">${texts.badge}</p>

      <div style="padding: 20px 0; text-align: left;">
        <h2 style="font-size: 18px; color: #111C2D; margin-top: 0;">${texts.salutation}</h2>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.body}
        </p>

        <div style="margin: 28px 0; text-align: center;">
          <a href="${catalogUrl}" style="background: #FBB03B; color: #111C2D; font-weight: 900; padding: 14px 28px; border-radius: 12px; text-decoration: none; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; display: inline-block;">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 16. NOTIFICACIÓN A COMPOSITOR: PARTITURA VENDIDA (COMPOSER SCORE SOLD)
// -------------------------------------------------------------------------------------------
export function generateComposerScoreSoldNotificationHTML({
  composerName,
  artisticName,
  scoreTitle,
  priceCop,
  netEarningsCop,
  dashboardUrl = `${STOREFRONT_URL}/compositor/dashboard/pagos`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  scoreTitle: string
  priceCop: number
  netEarningsCop?: number
  dashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName
  const formattedPrice = `$${Number(priceCop).toLocaleString(isEn ? "en-US" : "es-CO")} COP`
  const estimatedNet = netEarningsCop
    ? `$${Number(netEarningsCop).toLocaleString(isEn ? "en-US" : "es-CO")} COP`
    : `$${Math.round(Number(priceCop) * 0.85).toLocaleString(isEn ? "en-US" : "es-CO")} COP`

  const texts = isEn
    ? {
        docTitle: "🎉 You sold a score on Piano Colombia!",
        badge: "🎼 Score Sale Notification",
        subtitle: "Piano Colombia Marketplace",
        salutation: `Congratulations, ${name}! 🎹`,
        p1: `A customer has just purchased an authorized, watermarked copy of your sheet music <strong>"${scoreTitle}"</strong>.`,
        detailsTitle: "Transaction Summary:",
        scoreLabel: "Sheet Music Piece:",
        grossLabel: "Sale Price (Gross):",
        netLabel: "Your Royalty (Est. 85%):",
        note: "These royalties have been accumulated into your balance and will be disbursed to your registered bank account in the upcoming scheduled payout cycle.",
        ctaButton: "View Sales & Royalties Dashboard",
        footer: "© 2026 Piano Colombia · Royalties & Musical Heritage Diffusion",
      }
    : {
        docTitle: "🎉 ¡Has vendido una partitura en Piano Colombia!",
        badge: "🎼 Notificación de Venta de Partitura",
        subtitle: "Tienda Oficial Piano Colombia",
        salutation: `¡Felicitaciones, ${name}! 🎹`,
        p1: `Un comprador acaba de adquirir una copia autorizada con licencia nominativa de tu obra <strong>"${scoreTitle}"</strong>.`,
        detailsTitle: "Resumen de la Venta:",
        scoreLabel: "Obra Musical:",
        grossLabel: "Precio de Venta:",
        netLabel: "Tus Regalías (Est. 85%):",
        note: "Estas regalías han sido acumuladas en tu saldo de autor y serán transferidas a tu cuenta bancaria registrada en el próximo ciclo de liquidación de pagos.",
        ctaButton: "Ver Panel de Ventas y Regalías",
        footer: "© 2026 Piano Colombia · Regalías y Difusión de Música Colombiana",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #ECFDF5; color: #047857; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">${texts.subtitle}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p1}
        </p>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #0071BC; margin-top: 0; margin-bottom: 12px; font-weight: 900;">
            ${texts.detailsTitle}
          </h3>
          <table style="width: 100%; border-collapse: collapse; font-size: 12px; color: #111C2D;">
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b; width: 45%;">${texts.scoreLabel}</td>
              <td style="padding: 6px 0; font-weight: 800; color: #0071BC;">${scoreTitle}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">${texts.grossLabel}</td>
              <td style="padding: 6px 0; font-weight: bold;">${formattedPrice}</td>
            </tr>
            <tr style="border-top: 1px solid #CBD5E1;">
              <td style="padding: 8px 0; font-weight: 900; color: #047857;">${texts.netLabel}</td>
              <td style="padding: 8px 0; font-weight: 900; color: #047857; font-size: 13px;">${estimatedNet}</td>
            </tr>
          </table>
        </div>

        <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin: 20px 0;">
          ${texts.note}
        </p>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${dashboardUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #FBB03B; color: #111C2D; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(251,176,59,0.3);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 17. CONFIRMACIÓN A COMPOSITOR: PARTITURA ENVIADA A REVISIÓN (SCORE SUBMITTED CONFIRMATION)
// -------------------------------------------------------------------------------------------
export function generateComposerScoreSubmittedConfirmationHTML({
  composerName,
  artisticName,
  scoreTitle,
  genre,
  dashboardUrl = `${STOREFRONT_URL}/compositor/dashboard/partituras`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  scoreTitle: string
  genre?: string
  dashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "Sheet Music Received for Review - Piano Colombia",
        badge: "🎼 Editorial Review Queue",
        subtitle: "Technical & Editorial Desk",
        salutation: `Hello, ${name}!`,
        p1: `We have successfully received your sheet music piece <strong>"${scoreTitle}"</strong> (${genre || "Piano Solo"}). It has entered our editorial queue for technical and musicological review.`,
        processTitle: "🔍 Editorial Verification Steps:",
        step1: "1. Visual engraving quality and page clarity inspection.",
        step2: "2. Key signature, time signature, and measure number verification.",
        step3: "3. Generation of protected preview excerpts with DRM watermark.",
        step4: "4. Store catalog publication approval.",
        ctaButton: "View My Scores in Dashboard",
        footer: "© 2026 Piano Colombia · Editorial Curation & Quality Assurance",
      }
    : {
        docTitle: "Partitura Recibida para Revisión - Piano Colombia",
        badge: "🎼 Cola de Revisión Editorial",
        subtitle: "Mesa Técnica de Curaduría",
        salutation: `¡Hola, ${name}!`,
        p1: `Hemos recibido exitosamente tu obra <strong>"${scoreTitle}"</strong> (${genre || "Piano Solo"}). Ha ingresado a la mesa editorial para revisión técnica y musicológica.`,
        processTitle: "🔍 Pasos del Proceso de Curaduría:",
        step1: "1. Inspección de legibilidad del grabado y nitidez del PDF.",
        step2: "2. Validación de armadura, compás y numeración de compases.",
        step3: "3. Generación de muestras protegidas con marca de agua DRM.",
        step4: "4. Aprobación y publicación en el catálogo de la tienda.",
        ctaButton: "Ver Mis Partituras en el Panel",
        footer: "© 2026 Piano Colombia · Curaduría Editorial y Calidad Musical",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #EFF6FF; color: #1E40AF; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">${texts.subtitle}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p1}
        </p>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 20px 0; font-size: 12px; color: #334155; line-height: 1.6;">
          <h3 style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #0071BC; margin-top: 0; margin-bottom: 8px; font-weight: 900;">
            ${texts.processTitle}
          </h3>
          ${texts.step1}<br/>
          ${texts.step2}<br/>
          ${texts.step3}<br/>
          ${texts.step4}
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${dashboardUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #0071BC; color: #ffffff; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,113,188,0.3);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 18. CONFIRMACIÓN A COMPOSITOR: PERFIL ENVIADO A REVISIÓN (PROFILE SUBMITTED CONFIRMATION)
// -------------------------------------------------------------------------------------------
export function generateComposerProfileSubmittedConfirmationHTML({
  composerName,
  artisticName,
  dashboardUrl = `${STOREFRONT_URL}/compositor/dashboard/perfil`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  dashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "Profile Submitted for Review - Piano Colombia",
        badge: "📋 Profile Review Received",
        subtitle: "Composer Moderation Board",
        salutation: `Hello, ${name}!`,
        p1: "Your composer profile has been successfully submitted for editorial curation and approval. Our moderation team has been notified and is reviewing your artistic details.",
        note: "Once approved by our administrators, you will be able to upload your sheet music to the platform. You will receive an email confirmation as soon as review is complete.",
        ctaButton: "View My Profile",
        footer: "© 2026 Piano Colombia · Author Accreditation & Curation",
      }
    : {
        docTitle: "Perfil Enviado a Revisión - Piano Colombia",
        badge: "📋 Perfil Recibido en Revisión",
        subtitle: "Comité de Moderación de Autores",
        salutation: `¡Hola, ${name}!`,
        p1: "Tu perfil de compositor ha sido enviado exitosamente para revisión editorial y aprobación. Nuestro equipo de moderación ha sido notificado y se encuentra validando tus datos biográficos e institucionales.",
        note: "Una vez sea aprobado por nuestros administradores, podrás publicar tus partituras en la plataforma. Te enviaremos un correo tan pronto culmine la revisión.",
        ctaButton: "Ver Mi Perfil de Compositor",
        footer: "© 2026 Piano Colombia · Curaduría y Acreditación de Autores",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #EFF6FF; color: #1E40AF; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D; letter-spacing: -0.5px;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">${texts.subtitle}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p1}
        </p>

        <p style="font-size: 12px; color: #64748b; line-height: 1.5; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px; padding: 14px; margin: 20px 0;">
          ${texts.note}
        </p>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${dashboardUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #0071BC; color: #ffffff; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,113,188,0.3);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 19. NOTIFICACIÓN DE OBRA RETIRADA DE TIENDA POR ADMINISTRACIÓN (ADMIN -> COMPOSITOR)
// -------------------------------------------------------------------------------------------
export function generateScoreUnpublishedByAdminNotificationHTML({
  composerName,
  artisticName,
  scoreTitle,
  reason,
  salesCount = 0,
  dashboardUrl = `${STOREFRONT_URL}/compositor/dashboard?tab=partituras`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  scoreTitle: string
  reason: string
  salesCount?: number
  dashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "Score Unpublished from Store - Piano Colombia",
        badge: "📦 Score Unpublished from Store",
        committee: "Editorial & Store Administration",
        salutation: `Dear ${name},`,
        p1: `We inform you that the Piano Colombia administration has unpublished your score <strong>"${scoreTitle}"</strong> from the public store and catalog.`,
        reasonTitle: "Reason Stated by Administration:",
        defaultReason: "Unpublished by editorial administration decision.",
        rightsNotice: salesCount > 0
          ? `<strong>Preservation of buyer rights (${salesCount} purchase${salesCount > 1 ? "s" : ""}):</strong> Customers who have previously purchased this piece retain full lifetime access to download their watermarked digital license. The piece is no longer available for new purchases.`
          : `<strong>Direct unpublishing:</strong> This piece had no registered purchases and has been immediately removed from the catalog.`,
        republishNotice: "If you wish to make changes, update your score, or request a new review, you can do so directly from your Composer Catalog.",
        ctaButton: "Go to Composer Catalog",
        footer: "© 2026 Piano Colombia · Editorial & Catalog Administration",
      }
    : {
        docTitle: "Obra Retirada de la Tienda - Piano Colombia",
        badge: "📦 Obra Retirada de la Tienda",
        committee: "Administración Editorial de Catálogo",
        salutation: `Estimado(a) ${name},`,
        p1: `Te informamos que la administración de Piano Colombia ha retirado tu partitura <strong>"${scoreTitle}"</strong> de la tienda pública y del catálogo comercial.`,
        reasonTitle: "Motivo Registrado por el Administrador:",
        defaultReason: "Retirada por disposición editorial o técnica de la administración.",
        rightsNotice: salesCount > 0
          ? `<strong>Conservación de derechos de compradores (${salesCount} venta${salesCount > 1 ? "s" : ""}):</strong> Los clientes que adquirieron previamente esta obra conservan su derecho legítimo a descargar su licencia digital estampada en todo momento. La partitura ya no está disponible para nuevas compras.`
          : `<strong>Despublicación directa:</strong> Esta obra no contaba con compras registradas y ha sido desmontada de la tienda sin afectación a ningún usuario.`,
        republishNotice: "Si deseas ajustar la partitura, corregir la información o solicitar una nueva revisión editorial para republicarla, puedes ingresar a tu Catálogo de Obras.",
        ctaButton: "Ir a Mi Catálogo de Obras",
        footer: "© 2026 Piano Colombia · Administración Editorial y Curaduría",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #FEF3C7; color: #92400E; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">${texts.committee}</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p1}
        </p>

        <div style="background: #FFFBEB; border: 1px solid #FDE68A; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #92400E; margin-top: 0; margin-bottom: 8px; font-weight: 900;">
            ${texts.reasonTitle}
          </h3>
          <p style="font-size: 13px; color: #78350F; line-height: 1.6; margin: 0; font-style: italic;">
            "${reason || texts.defaultReason}"
          </p>
        </div>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px; padding: 16px; margin: 18px 0; font-size: 12px; color: #475569; line-height: 1.6;">
          <p style="margin: 0 0 8px;">
            ${texts.rightsNotice}
          </p>
          <p style="margin: 0; color: #64748b;">
            ${texts.republishNotice}
          </p>
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${dashboardUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #111C2D; color: #ffffff; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(17,28,45,0.25);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 17. NOTIFICACIÓN A ADMINISTRADORES DE OBRA DESPUBLICADA POR COMPOSITOR (COMPOSITOR -> ADMIN)
// -------------------------------------------------------------------------------------------
export function generateScoreUnpublishedByComposerNotificationHTML({
  adminName,
  composerName,
  artisticName,
  scoreTitle,
  reason,
  salesCount = 0,
  adminDashboardUrl = `${STOREFRONT_URL}/admin/partituras`,
  lang = "es",
}: {
  adminName: string
  composerName: string
  artisticName?: string
  scoreTitle: string
  reason: string
  salesCount?: number
  adminDashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const authorDisplay = artisticName ? `${artisticName} (${composerName})` : composerName

  const texts = isEn
    ? {
        docTitle: "Score Unpublished by Author - Piano Colombia Admin",
        badge: "📦 Score Retired by Author",
        salutation: `Hello, ${adminName}:`,
        p1: `The composer <strong>${authorDisplay}</strong> has removed the score <strong>"${scoreTitle}"</strong> from the public store and catalog.`,
        reasonTitle: "Reason Specified by Author:",
        defaultReason: "No specific reason provided.",
        salesInfo: `Historical Sales: ${salesCount} license${salesCount !== 1 ? "s" : ""} registered. Previous buyers retain access to download the file.`,
        ctaButton: "View Moderation Queue",
        footer: "© 2026 Piano Colombia · Store Management Alert",
      }
    : {
        docTitle: "Obra Despublicada por el Autor - Piano Colombia Admin",
        badge: "📦 Obra Retirada por el Compositor",
        salutation: `Hola, ${adminName}:`,
        p1: `El compositor <strong>${authorDisplay}</strong> ha retirado voluntariamente la partitura <strong>"${scoreTitle}"</strong> de la tienda pública y del catálogo activo.`,
        reasonTitle: "Motivo Manifestado por el Autor:",
        defaultReason: "Sin observaciones adicionales proporcionadas.",
        salesInfo: `Ventas Históricas: ${salesCount} licencia${salesCount !== 1 ? "s" : ""} registrada${salesCount !== 1 ? "s" : ""}. Los compradores conservan su derecho de descarga garantizado.`,
        ctaButton: "Ver Cola de Partituras en Admin",
        footer: "© 2026 Piano Colombia · Alerta de Gestión de Catálogo",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #F1F5F9; color: #334155; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">Consola Administrativa</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p1}
        </p>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin-top: 0; margin-bottom: 8px; font-weight: 900;">
            ${texts.reasonTitle}
          </h3>
          <p style="font-size: 13px; color: #1E293B; line-height: 1.6; margin: 0; font-style: italic;">
            "${reason || texts.defaultReason}"
          </p>
        </div>

        <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin: 16px 0;">
          📌 ${texts.salesInfo}
        </p>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${adminDashboardUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #0071BC; color: #ffffff; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,113,188,0.25);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 18. CONFIRMACIÓN AL COMPOSITOR DE SU OBRA RETIRADA (COMPOSITOR CONFIRMATION)
// -------------------------------------------------------------------------------------------
export function generateComposerScoreUnpublishedConfirmationHTML({
  composerName,
  artisticName,
  scoreTitle,
  reason,
  salesCount = 0,
  dashboardUrl = `${STOREFRONT_URL}/compositor/dashboard?tab=partituras`,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  scoreTitle: string
  reason: string
  salesCount?: number
  dashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "Unpublish Confirmation - Piano Colombia",
        badge: "📦 Store Removal Confirmation",
        salutation: `Dear ${name},`,
        p1: `We confirm that you have successfully unpublished your sheet music <strong>"${scoreTitle}"</strong> from the public store of Piano Colombia.`,
        reasonTitle: "Registered Reason:",
        defaultReason: "Unpublished by author.",
        rightsNotice: salesCount > 0
          ? `<strong>Important:</strong> Customers who previously bought this piece (${salesCount} purchase${salesCount > 1 ? "s" : ""}) will continue to have access to download their purchased digital file. The score will no longer appear in the store or catalog for new buyers.`
          : `<strong>0 Previous Sales:</strong> As this score had no prior sales, it has been cleanly removed from the public store.`,
        republishNotice: "You can re-edit and submit this piece again whenever you wish from your composer catalog.",
        ctaButton: "View My Catalog",
        footer: "© 2026 Piano Colombia · Composer Services",
      }
    : {
        docTitle: "Confirmación de Retiro de Tienda - Piano Colombia",
        badge: "📦 Confirmación de Despublicación",
        salutation: `Estimado(a) ${name},`,
        p1: `Te confirmamos que has retirado exitosamente tu partitura <strong>"${scoreTitle}"</strong> de la tienda pública de Piano Colombia.`,
        reasonTitle: "Motivo Registrado:",
        defaultReason: "Retirada voluntariamente por el autor.",
        rightsNotice: salesCount > 0
          ? `<strong>Importante:</strong> Los usuarios que ya adquirieron tu obra (${salesCount} venta${salesCount > 1 ? "s" : ""}) conservan su derecho legal a descargar su copia con licencia en cualquier momento. La partitura ya no aparecerá en la tienda ni podrá ser adquirida por nuevos compradores.`
          : `<strong>0 Ventas Previas:</strong> Dado que la partitura no contaba con ventas registradas, ha sido desmontada de la tienda sin compromisos de licencia pendientes.`,
        republishNotice: "Podrás editarla y volver a enviarla a revisión editorial cuando decidas volver a publicarla.",
        ctaButton: "Ver Mi Catálogo de Obras",
        footer: "© 2026 Piano Colombia · Atención a Compositores",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #EFF6FF; color: #1E40AF; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
        <p style="font-size: 11px; color: #64748b; margin: 0; font-weight: bold;">Gestión de Catálogo de Obras</p>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">
          ${texts.salutation}
        </p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">
          ${texts.p1}
        </p>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin-top: 0; margin-bottom: 8px; font-weight: 900;">
            ${texts.reasonTitle}
          </h3>
          <p style="font-size: 13px; color: #1E293B; line-height: 1.6; margin: 0; font-style: italic;">
            "${reason || texts.defaultReason}"
          </p>
        </div>

        <div style="background: #F0F3FF; border: 1px solid #D8E2FF; border-radius: 12px; padding: 16px; margin: 18px 0; font-size: 12px; color: #1E3A8A; line-height: 1.6;">
          <p style="margin: 0 0 8px;">
            ${texts.rightsNotice}
          </p>
          <p style="margin: 0; color: #3B82F6;">
            ${texts.republishNotice}
          </p>
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${dashboardUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #0071BC; color: #ffffff; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,113,188,0.25);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 19. NOTIFICACIÓN AL COMPOSITOR POR BAJA DE CUENTA (PROPIA O POR ADMINISTRADOR)
// -------------------------------------------------------------------------------------------
export function generateComposerDeactivatedHTML({
  composerName,
  artisticName,
  reasonLabel,
  reasonDetail,
  deactivatedBy,
  scoresArchivedCount = 0,
  purchasedLicensesPreserved = 0,
  lang = "es",
}: {
  composerName: string
  artisticName?: string
  reasonLabel: string
  reasonDetail?: string | null
  deactivatedBy: "composer" | "admin"
  scoresArchivedCount?: number
  purchasedLicensesPreserved?: number
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const name = artisticName || composerName
  const isSelf = deactivatedBy === "composer"

  const texts = isEn
    ? {
        docTitle: isSelf ? "Composer Account Deactivation Confirmation - Piano Colombia" : "Composer Account Deactivated - Piano Colombia",
        badge: isSelf ? "📦 Account Deactivation Confirmation" : "⚠️ Composer Account Deactivated",
        salutation: `Dear ${name},`,
        p1: isSelf
          ? "We confirm that your composer account on <strong>Piano Colombia</strong> has been deactivated and unpublished from the public store as requested."
          : "We inform you that the Piano Colombia administration has deactivated your composer account and unpublished your profile from the public store.",
        reasonTitle: "Registered Deactivation Reason:",
        scoresInfo: `<strong>Unpublished works:</strong> ${scoresArchivedCount} score${scoresArchivedCount !== 1 ? "s" : ""} removed from the public catalog.`,
        rightsInfo: purchasedLicensesPreserved > 0
          ? `<strong>Buyer access guaranteed:</strong> ${purchasedLicensesPreserved} previously purchased license${purchasedLicensesPreserved !== 1 ? "s" : ""} will remain available for buyers to download at any time.`
          : "<strong>No active licenses affected:</strong> Your works are no longer available for purchase in the store.",
        supportNote: "If you have pending royalties or wish to reactivate your account in the future, please contact us at soporte@pianocolombia.com.",
        footer: "© 2026 Piano Colombia · Composer Services",
      }
    : {
        docTitle: isSelf ? "Confirmación de Baja de Cuenta de Compositor - Piano Colombia" : "Cuenta de Compositor Dada de Baja - Piano Colombia",
        badge: isSelf ? "📦 Confirmación de Baja de Cuenta" : "⚠️ Cuenta de Compositor Dada de Baja",
        salutation: `Estimado(a) ${name},`,
        p1: isSelf
          ? "Te confirmamos que tu cuenta de compositor en <strong>Piano Colombia</strong> ha sido dada de baja y despublicada de la tienda pública según tu solicitud."
          : "Te informamos que la administración de Piano Colombia ha dado de baja tu cuenta de compositor y ha despublicado tu perfil de la tienda pública.",
        reasonTitle: "Motivo Registrado de Baja:",
        scoresInfo: `<strong>Obras despublicadas:</strong> ${scoresArchivedCount} partitura${scoresArchivedCount !== 1 ? "s" : ""} retirada${scoresArchivedCount !== 1 ? "s" : ""} del catálogo público.`,
        rightsInfo: purchasedLicensesPreserved > 0
          ? `<strong>Acceso garantizado a compradores:</strong> Las ${purchasedLicensesPreserved} licencia${purchasedLicensesPreserved !== 1 ? "s" : ""} adquirida${purchasedLicensesPreserved !== 1 ? "s" : ""} previamente siguen disponibles para que los compradores puedan descargarlas sin inconvenientes.`
          : "<strong>Sin licencias activas comprometidas:</strong> Tus obras ya no se encuentran disponibles para nuevas compras en la tienda.",
        supportNote: "Si tienes regalías pendientes por liquidar o deseas solicitar la reactivación de tu cuenta en el futuro, escríbenos a soporte@pianocolombia.com.",
        footer: "© 2026 Piano Colombia · Atención a Compositores",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: ${isSelf ? "#EFF6FF" : "#FEF2F2"}; color: ${isSelf ? "#1E40AF" : "#991B1B"}; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">${texts.salutation}</p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">${texts.p1}</p>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin-top: 0; margin-bottom: 8px; font-weight: 900;">
            ${texts.reasonTitle}
          </h3>
          <p style="font-size: 13px; color: #111C2D; font-weight: bold; margin: 0 0 6px;">${reasonLabel}</p>
          ${reasonDetail ? `<p style="font-size: 12px; color: #475569; line-height: 1.5; margin: 0; font-style: italic;">"${reasonDetail}"</p>` : ""}
        </div>

        <div style="background: #F0F3FF; border: 1px solid #D8E2FF; border-radius: 12px; padding: 16px; margin: 18px 0; font-size: 12px; color: #1E3A8A; line-height: 1.6;">
          <p style="margin: 0 0 8px;">${texts.scoresInfo}</p>
          <p style="margin: 0;">${texts.rightsInfo}</p>
        </div>

        <p style="font-size: 12px; color: #64748b; line-height: 1.5;">${texts.supportNote}</p>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}

// -------------------------------------------------------------------------------------------
// 20. ALERTA A ADMINISTRADORES POR BAJA DE COMPOSITOR (CON MÉTRICAS DE ENCUESTA)
// -------------------------------------------------------------------------------------------
export function generateAdminComposerDeactivatedAlertHTML({
  adminName = "Administrador",
  composerName,
  artisticName,
  composerEmail,
  reasonLabel,
  reasonDetail,
  scoresArchivedCount = 0,
  purchasedLicensesPreserved = 0,
  adminDashboardUrl = `${STOREFRONT_URL}/admin/compositores`,
  lang = "es",
}: {
  adminName?: string
  composerName: string
  artisticName?: string
  composerEmail: string
  reasonLabel: string
  reasonDetail?: string | null
  scoresArchivedCount?: number
  purchasedLicensesPreserved?: number
  adminDashboardUrl?: string
  lang?: EmailLanguage
}) {
  const isEn = lang === "en"
  const authorDisplay = artisticName || composerName

  const texts = isEn
    ? {
        docTitle: "Composer Account Deactivation Alert - Piano Colombia Admin",
        badge: "📉 Voluntary Composer Deactivation",
        salutation: `Hello ${adminName},`,
        p1: `Composer <strong>${authorDisplay}</strong> (${composerEmail}) has voluntarily deactivated their composer account. Their public profile and works have been unpublished from the store.`,
        reasonTitle: "Exit Survey Reason:",
        summary: `Archived scores: <strong>${scoresArchivedCount}</strong> · Preserved buyer licenses: <strong>${purchasedLicensesPreserved}</strong>`,
        ctaButton: "View Composers & Churn Metrics",
        footer: "© 2026 Piano Colombia · Admin Alert",
      }
    : {
        docTitle: "Alerta de Baja de Compositor - Piano Colombia Admin",
        badge: "📉 Baja Voluntaria de Compositor",
        salutation: `Hola, ${adminName}:`,
        p1: `El compositor <strong>${authorDisplay}</strong> (${composerEmail}) ha dado de baja voluntariamente su cuenta de compositor. Su perfil público y todas sus obras fueron despublicadas de la tienda.`,
        reasonTitle: "Motivo Seleccionado en Encuesta de Salida:",
        summary: `Obras despublicadas: <strong>${scoresArchivedCount}</strong> · Licencias de compradores preservadas: <strong>${purchasedLicensesPreserved}</strong>`,
        ctaButton: "Ver Compositores y Métricas de Bajas",
        footer: "© 2026 Piano Colombia · Alerta Administrativa",
      }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>${texts.docTitle}</title>
  </head>
  <body style="font-family: Arial, sans-serif; background-color: #F9F9FF; margin: 0; padding: 24px; color: #111C2D;">
    <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 20px; border: 1px solid #e2e8f0; padding: 36px; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="text-align: center; border-bottom: 2px solid #F0F3FF; padding-bottom: 20px;">
        <span style="display: inline-block; padding: 4px 12px; background: #FEF2F2; color: #991B1B; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">
          ${texts.badge}
        </span>
        <h1 style="font-size: 24px; font-weight: 900; margin: 12px 0 4px; color: #111C2D;">PIANO COLOMBIA</h1>
      </div>

      <div style="padding: 24px 0;">
        <p style="font-size: 15px; color: #111C2D; font-weight: bold; margin-top: 0;">${texts.salutation}</p>
        <p style="font-size: 13px; color: #475569; line-height: 1.6;">${texts.p1}</p>

        <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin: 20px 0;">
          <h3 style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin-top: 0; margin-bottom: 8px; font-weight: 900;">
            ${texts.reasonTitle}
          </h3>
          <p style="font-size: 13px; color: #111C2D; font-weight: bold; margin: 0 0 6px;">${reasonLabel}</p>
          ${reasonDetail ? `<p style="font-size: 12px; color: #475569; line-height: 1.5; margin: 0; font-style: italic;">"${reasonDetail}"</p>` : ""}
        </div>

        <p style="font-size: 12px; color: #475569; background: #F0F3FF; padding: 12px 16px; border-radius: 12px;">
          📌 ${texts.summary}
        </p>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${adminDashboardUrl}" target="_blank" style="display: inline-block; padding: 14px 28px; background: #0071BC; color: #ffffff; font-weight: 900; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,113,188,0.25);">
            ${texts.ctaButton}
          </a>
        </div>
      </div>

      <div style="border-top: 1px solid #f1f5f9; padding-top: 18px; text-align: center; font-size: 10px; color: #94a3b8;">
        ${texts.footer}
      </div>
    </div>
  </body>
  </html>
  `
}
