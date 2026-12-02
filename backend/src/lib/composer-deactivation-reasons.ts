export type DeactivationActor = "composer" | "admin"

export interface DeactivationReasonOption {
  code: string
  actor: DeactivationActor | "both"
  label_es: string
  label_en: string
}

export const COMPOSER_SELF_DEACTIVATION_REASONS: DeactivationReasonOption[] = [
  {
    code: "LOW_SALES",
    actor: "composer",
    label_es: "Bajas ventas o poca visibilidad de mis obras",
    label_en: "Low sales or insufficient visibility of my works",
  },
  {
    code: "COMMISSION_FEES",
    actor: "composer",
    label_es: "Condiciones de comisiones o pagos",
    label_en: "Commission or payout terms",
  },
  {
    code: "PLATFORM_USABILITY",
    actor: "composer",
    label_es: "Dificultad para usar la plataforma",
    label_en: "Difficulty using the platform",
  },
  {
    code: "RIGHTS_EXCLUSIVITY",
    actor: "composer",
    label_es: "Cesión de derechos o exclusividad con otra editorial",
    label_en: "Copyright transfer or exclusivity with another publisher",
  },
  {
    code: "TEMPORARY_BREAK",
    actor: "composer",
    label_es: "Pausa temporal o retiro de la actividad musical",
    label_en: "Temporary break or retirement from musical activity",
  },
  {
    code: "CATALOG_RESTRUCTURE",
    actor: "composer",
    label_es: "Reestructuración personal de mi catálogo de obras",
    label_en: "Personal restructuring of my catalog of works",
  },
  {
    code: "OTHER",
    actor: "both",
    label_es: "Otro motivo",
    label_en: "Other reason",
  },
]

export const ADMIN_DEACTIVATION_REASONS: DeactivationReasonOption[] = [
  {
    code: "COMPOSER_REQUEST",
    actor: "admin",
    label_es: "Solicitud directa del compositor (correo o soporte)",
    label_en: "Direct request from the composer (email or support)",
  },
  {
    code: "COPYRIGHT_ISSUE",
    actor: "admin",
    label_es: "Incidencia de derechos de autor o titularidad",
    label_en: "Copyright or ownership issue",
  },
  {
    code: "TERMS_VIOLATION",
    actor: "admin",
    label_es: "Incumplimiento de Términos y Condiciones",
    label_en: "Violation of Terms & Conditions",
  },
  {
    code: "INACTIVITY",
    actor: "admin",
    label_es: "Inactividad prolongada de la cuenta",
    label_en: "Prolonged account inactivity",
  },
  {
    code: "QUALITY_STANDARDS",
    actor: "admin",
    label_es: "Incumplimiento de estándares editoriales",
    label_en: "Failure to meet editorial standards",
  },
  {
    code: "DUPLICATE_ACCOUNT",
    actor: "admin",
    label_es: "Cuenta duplicada",
    label_en: "Duplicate account",
  },
  {
    code: "OTHER",
    actor: "both",
    label_es: "Otro motivo",
    label_en: "Other reason",
  },
]

export const ALL_DEACTIVATION_REASONS: DeactivationReasonOption[] = [
  ...COMPOSER_SELF_DEACTIVATION_REASONS.filter((r) => r.code !== "OTHER"),
  ...ADMIN_DEACTIVATION_REASONS,
]

export function resolveDeactivationReason(
  actor: DeactivationActor,
  reasonCode: string,
  reasonDetail?: string | null,
  lang: "es" | "en" = "es"
): {
  valid: boolean
  error?: string
  code: string
  label_es: string
  label_en: string
  detail: string | null
  fullReasonEs: string
  fullReasonEn: string
} {
  const normalizedCode = (reasonCode || "").trim().toUpperCase()
  const trimmedDetail = (reasonDetail || "").trim()

  const catalog =
    actor === "composer"
      ? COMPOSER_SELF_DEACTIVATION_REASONS
      : ADMIN_DEACTIVATION_REASONS

  const option =
    catalog.find((r) => r.code === normalizedCode) ||
    ALL_DEACTIVATION_REASONS.find((r) => r.code === normalizedCode)

  if (!option) {
    return {
      valid: false,
      error:
        lang === "en"
          ? "Please select a valid deactivation reason from the list."
          : "Por favor selecciona un motivo válido de la lista.",
      code: "",
      label_es: "",
      label_en: "",
      detail: null,
      fullReasonEs: "",
      fullReasonEn: "",
    }
  }

  if (option.code === "OTHER" && trimmedDetail.length < 3) {
    return {
      valid: false,
      error:
        lang === "en"
          ? "Please specify the reason when selecting 'Other reason'."
          : "Por favor especifica el motivo al seleccionar 'Otro motivo'.",
      code: option.code,
      label_es: option.label_es,
      label_en: option.label_en,
      detail: null,
      fullReasonEs: "",
      fullReasonEn: "",
    }
  }

  const fullReasonEs = trimmedDetail
    ? `${option.label_es}: ${trimmedDetail}`
    : option.label_es
  const fullReasonEn = trimmedDetail
    ? `${option.label_en}: ${trimmedDetail}`
    : option.label_en

  return {
    valid: true,
    code: option.code,
    label_es: option.label_es,
    label_en: option.label_en,
    detail: trimmedDetail || null,
    fullReasonEs,
    fullReasonEn,
  }
}
