export interface DeactivationReasonOption {
  code: string;
  label_es: string;
  label_en: string;
}

export const COMPOSER_SELF_DEACTIVATION_REASONS: DeactivationReasonOption[] = [
  {
    code: "LOW_SALES",
    label_es: "Bajas ventas o poca visibilidad de mis obras",
    label_en: "Low sales or insufficient visibility of my works",
  },
  {
    code: "COMMISSION_FEES",
    label_es: "Condiciones de comisiones o pagos",
    label_en: "Commission or payout terms",
  },
  {
    code: "PLATFORM_USABILITY",
    label_es: "Dificultad para usar la plataforma",
    label_en: "Difficulty using the platform",
  },
  {
    code: "RIGHTS_EXCLUSIVITY",
    label_es: "Cesión de derechos o exclusividad con otra editorial",
    label_en: "Copyright transfer or exclusivity with another publisher",
  },
  {
    code: "TEMPORARY_BREAK",
    label_es: "Pausa temporal o retiro de la actividad musical",
    label_en: "Temporary break or retirement from musical activity",
  },
  {
    code: "CATALOG_RESTRUCTURE",
    label_es: "Reestructuración personal de mi catálogo de obras",
    label_en: "Personal restructuring of my catalog of works",
  },
  {
    code: "OTHER",
    label_es: "Otro motivo",
    label_en: "Other reason",
  },
];

export const ADMIN_DEACTIVATION_REASONS: DeactivationReasonOption[] = [
  {
    code: "COMPOSER_REQUEST",
    label_es: "Solicitud directa del compositor (correo o soporte)",
    label_en: "Direct request from the composer (email or support)",
  },
  {
    code: "COPYRIGHT_ISSUE",
    label_es: "Incidencia de derechos de autor o titularidad",
    label_en: "Copyright or ownership issue",
  },
  {
    code: "TERMS_VIOLATION",
    label_es: "Incumplimiento de Términos y Condiciones",
    label_en: "Violation of Terms & Conditions",
  },
  {
    code: "INACTIVITY",
    label_es: "Inactividad prolongada de la cuenta",
    label_en: "Prolonged account inactivity",
  },
  {
    code: "QUALITY_STANDARDS",
    label_es: "Incumplimiento de estándares editoriales",
    label_en: "Failure to meet editorial standards",
  },
  {
    code: "DUPLICATE_ACCOUNT",
    label_es: "Cuenta duplicada",
    label_en: "Duplicate account",
  },
  {
    code: "OTHER",
    label_es: "Otro motivo",
    label_en: "Other reason",
  },
];
