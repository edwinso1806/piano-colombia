"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import {
  getAdminComposersQueue,
  approveComposerAdmin,
  rejectComposerAdmin,
  getCommissionSettings,
  updateComposerCommission,
  updateComposerEditorialAdmin,
  deactivateComposerAdminApi,
  getComposerDeactivationMetricsAdmin,
} from "@/lib/api-client";
import { ADMIN_DEACTIVATION_REASONS } from "@/lib/deactivation-reasons";

export default function AdminCompositoresPage() {
  const { admin } = useAuth();
  const [composersList, setComposersList] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("TODOS");
  const [loading, setLoading] = useState(true);
  const [rejectedId, setRejectedId] = useState<string | null>(null);
  const [isPermanentBlock, setIsPermanentBlock] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [defaultCommission, setDefaultCommission] = useState<number>(15);
  const [defaultCommissionFixed, setDefaultCommissionFixed] = useState<number>(0);
  const [editingCommissionId, setEditingCommissionId] = useState<string | null>(null);
  const [commissionValueInput, setCommissionValueInput] = useState<string>("");
  const [commissionFixedInput, setCommissionFixedInput] = useState<string>("");
  const [expandedPhotoUrl, setExpandedPhotoUrl] = useState<string | null>(null);

  // Modal de Baja de Cuenta de Compositor (con encuesta de motivos)
  const [deactivatingComposer, setDeactivatingComposer] = useState<any | null>(null);
  const [deactivateReasonCode, setDeactivateReasonCode] = useState<string>("");
  const [deactivateReasonDetail, setDeactivateReasonDetail] = useState<string>("");
  const [deactivateError, setDeactivateError] = useState<string | null>(null);
  const [isDeactivating, setIsDeactivating] = useState(false);

  // Métricas de Bajas de Compositores (Encuesta)
  const [deactivationMetrics, setDeactivationMetrics] = useState<any | null>(null);
  const [showMetricsPanel, setShowMetricsPanel] = useState(false);

  // Modal de Corrección Editorial / Ortográfica (sin alterar estado de moderación)
  const [editingComposerText, setEditingComposerText] = useState<any | null>(null);
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editArtisticName, setEditArtisticName] = useState("");
  const [editRegion, setEditRegion] = useState("");
  const [editBioEs, setEditBioEs] = useState("");
  const [editBioEn, setEditBioEn] = useState("");
  const [editAutoTranslateEn, setEditAutoTranslateEn] = useState(true);
  const [savingEditorial, setSavingEditorial] = useState(false);

  // Estados para Toast Notification y Validación en Modal
  const [toast, setToast] = useState<{
    type: "success" | "error" | "warning" | "info";
    title: string;
    message: string;
  } | null>(null);
  const [modalValidationError, setModalValidationError] = useState<string | null>(null);
  const [confirmingBlock, setConfirmingBlock] = useState(false);

  const showToast = (type: "success" | "error" | "warning" | "info", title: string, message: string) => {
    setToast({ type, title, message });
    setTimeout(() => {
      setToast(prev => prev && prev.title === title ? null : prev);
    }, 5000);
  };

  const fetchComposersAndSettings = async () => {
    setLoading(true);
    try {
      const [composersData, commissionData, metricsData] = await Promise.all([
        getAdminComposersQueue(),
        getCommissionSettings(),
        getComposerDeactivationMetricsAdmin(),
      ]);

      if (metricsData && metricsData.success) {
        setDeactivationMetrics(metricsData);
      }

      if (commissionData && commissionData.success) {
        setDefaultCommission(commissionData.defaultCommission || 15);
        setDefaultCommissionFixed(commissionData.defaultCommissionFixed || 0);
      }

      const commissionMap = new Map();
      if (commissionData?.composers) {
        commissionData.composers.forEach((c: any) => {
          commissionMap.set(c.id, {
            customCommission: c.customCommission,
            customCommissionFixed: c.customCommissionFixed,
            effectiveCommission: c.effectiveCommission,
            effectiveCommissionFixed: c.effectiveCommissionFixed,
          });
        });
      }

      if (composersData && composersData.length > 0) {
        setComposersList(composersData.map((c: any) => {
          const commInfo = commissionMap.get(c.id);
          return {
            id: c.id,
            firstName: c.first_name || "",
            lastName: c.last_name || "",
            name: c.artistic_name || `${c.first_name || ""} ${c.last_name || ""}`.trim() || "Sin Nombre",
            pseudonym: c.artistic_name || "N/A",
            photoUrl: c.photo_url || null,
            bioEs: c.bio_es || "",
            bioEn: c.bio_en || "",
            docType: c.bank_account?.document_type || "CC",
            docNumber: c.bank_account?.document_number || "Pendiente",
            accountHolder: c.bank_account?.account_holder_name || `${c.first_name || ""} ${c.last_name || ""}`.trim(),
            country: "Colombia",
            city: c.region || "Colombia",
            email: c.email,
            phone: c.phone || "No registrado",
            date: new Date(c.created_at || c.createdAt || Date.now()).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }),
            status:
              c.status === "PENDING_APPROVAL"
                ? "PENDIENTE"
                : c.status === "APPROVED"
                ? "APROBADO"
                : c.status === "BLOCKED"
                ? "BLOQUEADO"
                : c.status === "DEACTIVATED"
                ? "DADO_DE_BAJA"
                : c.status === "DRAFT"
                ? "BORRADOR"
                : "RECHAZADO",
            approvalAttempts: c.approval_attempts !== undefined ? Number(c.approval_attempts) : 0,
            rejectionReason: c.rejection_reason || null,
            deactivationReasonCode: c.deactivation_reason_code || null,
            deactivationReasonLabel: c.deactivation_reason_label || null,
            deactivationReasonDetail: c.deactivation_reason_detail || null,
            deactivatedAt: c.deactivated_at || null,
            deactivatedBy: c.deactivated_by || null,
            bankName: c.bank_account?.bank_name || "No especificado",
            accountType: c.bank_account?.account_type || "Ahorros",
            accountNumber: c.bank_account?.account_number || "No especificado",
            customCommission: commInfo?.customCommission ?? (c.commission_percentage !== null ? Number(c.commission_percentage) : null),
            customCommissionFixed: commInfo?.customCommissionFixed ?? (c.commission_fixed_cop !== null && c.commission_fixed_cop !== undefined ? Number(c.commission_fixed_cop) : null),
            effectiveCommission: commInfo?.effectiveCommission ?? (c.commission_percentage !== null ? Number(c.commission_percentage) : (commissionData?.defaultCommission || 15)),
            effectiveCommissionFixed: commInfo?.effectiveCommissionFixed ?? (c.commission_fixed_cop !== null && c.commission_fixed_cop !== undefined ? Number(c.commission_fixed_cop) : (commissionData?.defaultCommissionFixed || 0)),
          };
        }));
      } else {
        setComposersList([]);
      }
    } catch (err) {
      console.error("Error al cargar compositores y comisiones:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchComposersAndSettings();
  }, []);

  const openComposerEditorialModal = (c: any) => {
    setEditingComposerText(c);
    setEditFirstName(c.firstName || "");
    setEditLastName(c.lastName || "");
    setEditArtisticName(c.pseudonym && c.pseudonym !== "N/A" ? c.pseudonym : "");
    setEditRegion(c.city || "");
    setEditBioEs(c.bioEs || "");
    setEditBioEn(c.bioEn || "");
    setEditAutoTranslateEn(!c.bioEn);
  };

  const handleSaveComposerEditorial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingComposerText) return;
    setSavingEditorial(true);
    try {
      const res = await updateComposerEditorialAdmin(editingComposerText.id, {
        first_name: editFirstName.trim(),
        last_name: editLastName.trim(),
        artistic_name: editArtisticName.trim(),
        region: editRegion.trim(),
        bio_es: editBioEs,
        bio_en: editBioEn,
        auto_translate_en: editAutoTranslateEn,
      });
      const updated = res?.composer;
      setComposersList((prev) =>
        prev.map((item) =>
          item.id === editingComposerText.id
            ? {
                ...item,
                firstName: updated?.first_name ?? editFirstName.trim(),
                lastName: updated?.last_name ?? editLastName.trim(),
                pseudonym: updated?.artistic_name || "N/A",
                name:
                  updated?.artistic_name ||
                  `${updated?.first_name || editFirstName} ${updated?.last_name || editLastName}`.trim() ||
                  item.name,
                city: updated?.region ?? editRegion.trim(),
                bioEs: updated?.bio_es ?? editBioEs.trim(),
                bioEn: updated?.bio_en ?? editBioEn.trim(),
              }
            : item
        )
      );
      setEditingComposerText(null);
      showToast(
        "success",
        "Corrección Editorial Guardada",
        "Se actualizaron los textos del compositor sin modificar su estado de aprobación."
      );
    } catch (err: any) {
      showToast("error", "Error al Guardar", err.message || "No se pudieron guardar los cambios.");
    } finally {
      setSavingEditorial(false);
    }
  };

  const handleApprove = async (id: string) => {
    setActionLoading(id);
    try {
      await approveComposerAdmin(id);
      setComposersList(prev => prev.map(c => c.id === id ? {
        ...c,
        status: "APROBADO",
        deactivationReasonCode: null,
        deactivationReasonLabel: null,
        deactivationReasonDetail: null,
        deactivatedAt: null,
        deactivatedBy: null,
      } : c));
      showToast(
        "success",
        "Compositor Aprobado / Reactivado",
        "Se ha activado su perfil en el catálogo y se le notificó por correo."
      );
      const refreshedMetrics = await getComposerDeactivationMetricsAdmin();
      if (refreshedMetrics && refreshedMetrics.success) {
        setDeactivationMetrics(refreshedMetrics);
      }
    } catch (err: any) {
      console.error(err);
      showToast("error", "Error al Aprobar", err.message || "No se pudo procesar la aprobación.");
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectSubmit = async (id: string, blockMode: boolean) => {
    if (!rejectionReason.trim()) {
      setModalValidationError(
        blockMode 
          ? "Por favor escribe el motivo del bloqueo definitivo." 
          : "Por favor escribe las observaciones para que el compositor sepa qué corregir."
      );
      return;
    }
    setModalValidationError(null);

    // Si es modo bloqueo y aún no ha confirmado en el paso 2 del modal
    if (blockMode && !confirmingBlock) {
      setConfirmingBlock(true);
      return;
    }

    setActionLoading(id);
    try {
      await rejectComposerAdmin(id, rejectionReason, blockMode);
      setComposersList(prev => prev.map(c => c.id === id ? { 
        ...c, 
        status: blockMode ? "BLOQUEADO" : "RECHAZADO",
        rejectionReason: rejectionReason 
      } : c));
      setRejectedId(null);
      setRejectionReason("");
      setIsPermanentBlock(false);
      setConfirmingBlock(false);
      setModalValidationError(null);

      if (blockMode) {
        showToast(
          "error",
          "Compositor Bloqueado Definitivamente",
          "Se cerró la solicitud permanentemente y se envió correo de resolución definitiva."
        );
      } else {
        showToast(
          "warning",
          "Solicitud Rechazada con Observaciones",
          "Se notificó al compositor por correo para que realice las correcciones y vuelva a enviar su perfil."
        );
      }
    } catch (err: any) {
      console.error(err);
      showToast("error", "Error en Moderación", err.message || "No se pudo procesar la moderación.");
    } finally {
      setActionLoading(null);
    }
  };

  const handleSaveComposerCommission = async (composerId: string) => {
    setActionLoading(composerId);
    try {
      const val = commissionValueInput.trim() === "" ? null : Number(commissionValueInput);
      const fixedVal = commissionFixedInput.trim() === "" ? null : Number(commissionFixedInput);
      await updateComposerCommission(composerId, val, fixedVal);
      showToast(
        "success",
        "Comisión Actualizada",
        val !== null || fixedVal !== null
          ? `Comisión fijada al ${val !== null ? `${val}%` : `${defaultCommission}% (general)`} + $${(fixedVal !== null ? fixedVal : defaultCommissionFixed).toLocaleString("es-CO")} COP.`
          : "Se restableció a la comisión general de la plataforma."
      );
      setEditingCommissionId(null);
      setCommissionValueInput("");
      setCommissionFixedInput("");
      fetchComposersAndSettings();
    } catch (err: any) {
      showToast("error", "Error al Guardar Comisión", err.message || "No se pudo actualizar la comisión.");
    } finally {
      setActionLoading(null);
    }
  };

  const openAdminDeactivateModal = (c: any) => {
    setDeactivatingComposer(c);
    setDeactivateReasonCode("");
    setDeactivateReasonDetail("");
    setDeactivateError(null);
  };

  const handleConfirmAdminDeactivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deactivatingComposer) return;
    setDeactivateError(null);

    if (!deactivateReasonCode) {
      setDeactivateError("Por favor selecciona un motivo de la encuesta antes de continuar.");
      return;
    }
    if (deactivateReasonCode === "OTHER" && deactivateReasonDetail.trim().length < 3) {
      setDeactivateError("Por favor especifica el motivo al seleccionar 'Otro motivo'.");
      return;
    }

    setIsDeactivating(true);
    try {
      const res = await deactivateComposerAdminApi(deactivatingComposer.id, {
        reason_code: deactivateReasonCode,
        reason_detail: deactivateReasonDetail.trim() || undefined,
        admin_email: admin?.email || undefined,
      });

      const selectedOpt = ADMIN_DEACTIVATION_REASONS.find((r) => r.code === deactivateReasonCode);
      setComposersList((prev) =>
        prev.map((item) =>
          item.id === deactivatingComposer.id
            ? {
                ...item,
                status: "DADO_DE_BAJA",
                deactivationReasonCode: res?.composer?.deactivation_reason_code || deactivateReasonCode,
                deactivationReasonLabel: res?.composer?.deactivation_reason_label || selectedOpt?.label_es || deactivateReasonCode,
                deactivationReasonDetail: res?.composer?.deactivation_reason_detail ?? (deactivateReasonDetail.trim() || null),
                deactivatedAt: res?.composer?.deactivated_at || new Date().toISOString(),
                deactivatedBy: "admin",
              }
            : item
        )
      );

      setDeactivatingComposer(null);
      setDeactivateReasonCode("");
      setDeactivateReasonDetail("");
      showToast(
        "warning",
        "Cuenta de Compositor Dada de Baja",
        res?.message ||
          `Compositor despublicado de la tienda. Se archivaron ${res?.scores_archived_count ?? 0} obra(s) y se preservaron ${res?.purchased_licenses_preserved ?? 0} licencia(s) compradas.`
      );

      // Refrescar métricas de encuesta
      const refreshedMetrics = await getComposerDeactivationMetricsAdmin();
      if (refreshedMetrics && refreshedMetrics.success) {
        setDeactivationMetrics(refreshedMetrics);
      }
    } catch (err: any) {
      setDeactivateError(err.message || "No fue posible dar de baja la cuenta del compositor.");
    } finally {
      setIsDeactivating(false);
    }
  };

  const filteredComposers = composersList.filter((c) => {
    if (statusFilter === "TODOS") return true;
    return c.status === statusFilter;
  });

  const statusCounts = {
    TODOS: composersList.length,
    APROBADO: composersList.filter((c) => c.status === "APROBADO").length,
    PENDIENTE: composersList.filter((c) => c.status === "PENDIENTE").length,
    RECHAZADO: composersList.filter((c) => c.status === "RECHAZADO").length,
    BORRADOR: composersList.filter((c) => c.status === "BORRADOR").length,
    DADO_DE_BAJA: composersList.filter((c) => c.status === "DADO_DE_BAJA").length,
    BLOQUEADO: composersList.filter((c) => c.status === "BLOQUEADO").length,
  };

  return (
    <div className="space-y-8 text-[#111C2D]">
      
      {/* Header de Módulo */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F0F3FF] border border-[#0071BC]/10 text-[#0071BC] text-[11px] font-extrabold uppercase tracking-wider mb-2 font-montserrat">
            <span className="material-symbols-outlined text-xs">person_check</span>
            Moderación Integral de Compositores • Cloudflare R2
          </div>
          <h1 className="text-3xl font-black font-montserrat text-[#111C2D] tracking-tight">
            Aprobación de Compositores & Perfiles
          </h1>
          <p className="text-xs md:text-sm text-[#4C4546] font-medium max-w-2xl leading-relaxed">
            Revisa las solicitudes de registro con su <strong>fotografía oficial</strong> en Cloudflare R2, biografía completa y datos bancarios antes de autorizar su acceso al catálogo.
          </p>
        </div>

        <Link
          href="/admin/dashboard"
          className="self-start md:self-auto px-4 py-2.5 bg-[#F0F3FF] hover:bg-[#111C2D] text-[#111C2D] hover:text-white rounded-xl text-xs font-bold font-montserrat transition inline-flex items-center gap-1.5"
        >
          <span className="material-symbols-outlined text-sm">dashboard</span>
          Volver al Tablero
        </Link>
      </div>

      {/* Banner de Comisión General */}
      <div className="p-4 bg-amber-50/70 border border-amber-200/70 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <span className="material-symbols-outlined text-amber-600 text-xl shrink-0">percent</span>
          <div>
            <span className="font-extrabold font-montserrat text-[#111C2D]">Comisión General Vigente: </span>
            <span className="font-black text-[#0071BC] font-mono">
              {defaultCommission}%{defaultCommissionFixed > 0 ? ` + $${defaultCommissionFixed.toLocaleString("es-CO")} COP` : ""}
            </span>
            <span className="text-[#4C4546] ml-2 font-medium">(Aplica por descarga a los autores sin tasa personalizada).</span>
          </div>
        </div>

        <Link
          href="/admin/cms"
          className="text-[11px] font-extrabold text-[#0071BC] hover:underline font-montserrat"
        >
          Editar Comisión General en CMS / Configuración →
        </Link>
      </div>

      {/* Panel de Métricas de Bajas de Compositores (Encuesta de Salida) */}
      <div className="bg-white rounded-2xl border border-black/5 shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => setShowMetricsPanel((prev) => !prev)}
          className="w-full p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-[#F0F3FF]/40 transition cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-xl">analytics</span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-black font-montserrat text-[#111C2D]">
                  Métricas de Bajas de Compositores (Encuesta de Motivos)
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black font-mono bg-rose-50 text-rose-700 border border-rose-200">
                  {deactivationMetrics?.summary?.total_deactivations ?? 0} bajas registradas
                </span>
              </div>
              <p className="text-xs text-[#4C4546]">
                Consulta el desglose estadístico de motivos por los que compositores o administradores dan de baja cuentas.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#0071BC] font-montserrat">
            <span>{showMetricsPanel ? "Ocultar métricas" : "Ver métricas"}</span>
            <span className="material-symbols-outlined text-base">
              {showMetricsPanel ? "expand_less" : "expand_more"}
            </span>
          </span>
        </button>

        {showMetricsPanel && (
          <div className="p-5 sm:p-6 border-t border-black/5 space-y-6 bg-[#F9F9FF]/60">
            {/* Resumen KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-4 bg-white rounded-xl border border-black/5">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#4C4546] font-montserrat">
                  Total Bajas Históricas
                </span>
                <span className="text-2xl font-black font-montserrat text-[#111C2D]">
                  {deactivationMetrics?.summary?.total_deactivations ?? 0}
                </span>
              </div>
              <div className="p-4 bg-white rounded-xl border border-black/5">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#4C4546] font-montserrat">
                  Por el Compositor
                </span>
                <span className="text-2xl font-black font-montserrat text-amber-600">
                  {deactivationMetrics?.summary?.by_composer ?? 0}
                </span>
              </div>
              <div className="p-4 bg-white rounded-xl border border-black/5">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#4C4546] font-montserrat">
                  Por Administración
                </span>
                <span className="text-2xl font-black font-montserrat text-rose-600">
                  {deactivationMetrics?.summary?.by_admin ?? 0}
                </span>
              </div>
              <div className="p-4 bg-white rounded-xl border border-black/5">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#4C4546] font-montserrat">
                  Licencias Preservadas
                </span>
                <span className="text-2xl font-black font-montserrat text-emerald-600">
                  {deactivationMetrics?.summary?.total_licenses_preserved ?? 0}
                </span>
              </div>
            </div>

            {/* Distribución por Motivo */}
            <div className="bg-white p-5 rounded-xl border border-black/5 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-[#111C2D] font-montserrat">
                Distribución por Motivo de Baja
              </h3>
              {deactivationMetrics?.by_reason && deactivationMetrics.by_reason.length > 0 ? (
                <div className="space-y-3">
                  {deactivationMetrics.by_reason.map((item: any) => (
                    <div key={item.reason_code} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#111C2D]">{item.reason_label}</span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {item.reason_code}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span className="text-[#4C4546]">
                            Comp: {item.by_composer} · Admin: {item.by_admin}
                          </span>
                          <span className="font-black text-[#0071BC]">
                            {item.count} ({item.percentage}%)
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#0071BC] to-[#FBB03B] rounded-full transition-all duration-300"
                          style={{ width: `${Math.max(4, item.percentage)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#4C4546] italic">
                  Aún no hay bajas de cuentas registradas en la plataforma.
                </p>
              )}
            </div>

            {/* Detalles de "Otro motivo" / Comentarios */}
            {deactivationMetrics?.other_details && deactivationMetrics.other_details.length > 0 && (
              <div className="bg-white p-5 rounded-xl border border-black/5 space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#111C2D] font-montserrat">
                  Respuestas Detalladas y Opción &ldquo;Otro motivo&rdquo;
                </h3>
                <div className="divide-y divide-black/5">
                  {deactivationMetrics.other_details.slice(0, 10).map((entry: any) => (
                    <div key={entry.id} className="py-2.5 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#111C2D]">
                          {entry.composer_name}{" "}
                          <span className="font-mono font-normal text-[#4C4546]">({entry.composer_email})</span>
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                            {entry.deactivated_by === "composer" ? "Por Compositor" : "Por Admin"}
                          </span>
                          <span className="text-[11px] text-[#4C4546]">
                            {new Date(entry.created_at).toLocaleDateString("es-CO", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}
                          </span>
                        </div>
                      </div>
                      <p className="text-[#4C4546]">
                        <strong className="text-[#0071BC]">{entry.reason_label}:</strong>{" "}
                        <span className="italic">&ldquo;{entry.reason_detail}&rdquo;</span>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Filtros de Estado */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: "TODOS", label: "Todos" },
          { key: "APROBADO", label: "Aprobados" },
          { key: "PENDIENTE", label: "Pendientes" },
          { key: "RECHAZADO", label: "En Corrección" },
          { key: "BORRADOR", label: "Borradores" },
          { key: "DADO_DE_BAJA", label: "Dados de Baja" },
          { key: "BLOQUEADO", label: "Bloqueados" },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold font-montserrat transition cursor-pointer ${
              statusFilter === tab.key
                ? "bg-[#111C2D] text-white shadow-xs"
                : "bg-white text-[#4C4546] hover:text-[#111C2D] border border-black/10"
            }`}
          >
            {tab.label} ({(statusCounts as any)[tab.key] ?? 0})
          </button>
        ))}
      </div>

      {/* Lista de Solicitudes y Compositores */}
      <div className="space-y-6">
        {loading ? (
          <div className="p-12 text-center bg-white rounded-2xl border border-black/5 shadow-xs">
            <div className="w-8 h-8 border-3 border-[#0071BC] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
            <p className="text-xs font-bold text-[#4C4546] uppercase tracking-wider font-montserrat">Consultando solicitudes y acuerdos en PostgreSQL...</p>
          </div>
        ) : filteredComposers.length === 0 ? (
          <div className="p-12 text-center bg-white rounded-2xl border border-black/5 shadow-xs space-y-3">
            <span className="material-symbols-outlined text-4xl text-[#4C4546]/40">inbox</span>
            <p className="text-sm font-bold text-[#111C2D] font-montserrat">
              {composersList.length === 0
                ? "No hay solicitudes ni compositores registrados en este momento."
                : "No hay compositores en el estado seleccionado."}
            </p>
          </div>
        ) : filteredComposers.map((c) => (
          <div key={c.id} className="bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] p-6 md:p-8 space-y-6">
            
            {/* Header de la Tarjeta con Fotografía */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-5 border-b border-black/5 pb-6">
              <div className="flex items-start gap-4">
                {/* Fotografía de Perfil en R2 */}
                <div
                  onClick={() => c.photoUrl && setExpandedPhotoUrl(c.photoUrl)}
                  className={`relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden shrink-0 border-2 border-[#FBB03B] shadow-sm bg-[#111C2D] flex items-center justify-center font-montserrat font-black text-2xl text-white ${
                    c.photoUrl ? "cursor-zoom-in group" : ""
                  }`}
                >
                  {c.photoUrl ? (
                    <>
                      <img src={c.photoUrl} alt={c.name} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <span className="material-symbols-outlined text-white text-xl">zoom_in</span>
                      </div>
                    </>
                  ) : (
                    <span>{c.name.slice(0, 2).toUpperCase()}</span>
                  )}
                </div>

                  <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1 text-[10px] px-2.5 py-0.5 rounded-full font-extrabold font-montserrat whitespace-nowrap shrink-0 ${
                      c.status === "PENDIENTE" ? "bg-amber-50 text-amber-800 border border-amber-200" :
                      c.status === "APROBADO" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" :
                      c.status === "BLOQUEADO" ? "bg-zinc-900 text-white border border-zinc-700" :
                      c.status === "DADO_DE_BAJA" ? "bg-slate-200 text-slate-800 border border-slate-300" :
                      c.status === "BORRADOR" ? "bg-slate-100 text-slate-700 border border-slate-300" :
                      "bg-amber-50 text-amber-900 border border-amber-300"
                    }`}>
                      {c.status === "PENDIENTE" && <span className="material-symbols-outlined text-xs">hourglass_top</span>}
                      {c.status === "APROBADO" && <span className="material-symbols-outlined text-xs">check_circle</span>}
                      {c.status === "BLOQUEADO" && <span className="material-symbols-outlined text-xs">block</span>}
                      {c.status === "DADO_DE_BAJA" && <span className="material-symbols-outlined text-xs">person_off</span>}
                      {c.status === "BORRADOR" && <span className="material-symbols-outlined text-xs">draw</span>}
                      {c.status === "RECHAZADO" && <span className="material-symbols-outlined text-xs">edit_note</span>}
                      {c.status === "BORRADOR"
                        ? "BORRADOR / EN EDICIÓN"
                        : c.status === "RECHAZADO"
                        ? "CON SUGERENCIAS (EN CORRECCIÓN)"
                        : c.status === "DADO_DE_BAJA"
                        ? "DADO DE BAJA (DESPUBLICADO)"
                        : c.status}
                    </span>

                    {/* Badge de Intentos de Aprobación */}
                    <span className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-black font-mono border ${
                      c.approvalAttempts > 2 
                        ? "bg-rose-50 text-rose-700 border-rose-300" 
                        : c.approvalAttempts > 1 
                        ? "bg-amber-50 text-amber-800 border-amber-300" 
                        : "bg-blue-50 text-[#0071BC] border-blue-200"
                    }`}>
                      <span className="material-symbols-outlined text-xs">history</span>
                      Intento #{c.approvalAttempts}
                    </span>

                    {c.photoUrl ? (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-bold bg-blue-50 text-blue-700 border border-blue-200">
                        <span className="material-symbols-outlined text-xs">cloud_done</span> Foto en R2
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-50 text-amber-700 border border-amber-200">
                        Sin Foto de Perfil
                      </span>
                    )}

                    <span className="text-xs text-[#4C4546] font-medium">ID: {c.id} • Registrado: {c.date}</span>
                  </div>

                  <h2 className="text-2xl font-black font-montserrat text-[#111C2D] mt-1.5">{c.name}</h2>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs mt-1">
                    <span className="text-[#0071BC] font-bold">Pseudónimo: {c.pseudonym}</span>
                    <span className="text-[#4C4546]">•</span>
                    <span className="text-[#4C4546]">Nombre Real: {c.firstName} {c.lastName}</span>
                    <span className="text-[#4C4546]">•</span>
                    <span className="text-[#4C4546] font-mono">{c.email}</span>
                    <span className="text-[#4C4546]">•</span>
                    <span className="text-[#4C4546] font-mono">{c.phone}</span>
                  </div>

                  {c.rejectionReason && (
                    <div className="mt-2 p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 flex items-start gap-2">
                      <span className="material-symbols-outlined text-sm text-rose-600 shrink-0 mt-0.5">info</span>
                      <div>
                        <strong>Observaciones previas:</strong> &ldquo;{c.rejectionReason}&rdquo;
                      </div>
                    </div>
                  )}

                  {c.status === "DADO_DE_BAJA" && (
                    <div className="mt-2 p-3 bg-slate-100 border border-slate-300 rounded-xl text-xs text-slate-800 flex items-start gap-2">
                      <span className="material-symbols-outlined text-base text-slate-600 shrink-0 mt-0.5">person_off</span>
                      <div className="space-y-0.5">
                        <div>
                          <strong>Cuenta dada de baja</strong>{" "}
                          ({c.deactivatedBy === "composer" ? "Por el propio compositor" : "Por administración"}
                          {c.deactivatedAt
                            ? ` • ${new Date(c.deactivatedAt).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" })}`
                            : ""}
                          )
                        </div>
                        {c.deactivationReasonLabel && (
                          <div>
                            <strong>Motivo:</strong> {c.deactivationReasonLabel}
                            {c.deactivationReasonDetail ? ` — "${c.deactivationReasonDetail}"` : ""}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto shrink-0">
                {c.status === "APROBADO" && (
                  <button
                    type="button"
                    onClick={() => openAdminDeactivateModal(c)}
                    disabled={actionLoading === c.id}
                    className="px-4 py-2.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 rounded-xl text-xs font-extrabold uppercase tracking-wider font-montserrat flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-base">person_remove</span>
                    Dar de Baja Cuenta
                  </button>
                )}

                {c.status === "DADO_DE_BAJA" && (
                  <button
                    type="button"
                    onClick={() => handleApprove(c.id)}
                    disabled={actionLoading === c.id}
                    className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider font-montserrat flex items-center justify-center gap-1.5 transition shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-base">restart_alt</span>
                    Reactivar Cuenta
                  </button>
                )}
                {c.status === "PENDIENTE" && (
                  <>
                    <button
                      onClick={() => handleApprove(c.id)}
                      disabled={actionLoading === c.id}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider font-montserrat flex items-center justify-center gap-1.5 transition shadow-sm disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-base">check</span>
                      Aprobar
                    </button>
                    <button
                      onClick={() => {
                        setRejectedId(c.id);
                        setIsPermanentBlock(false);
                        setRejectionReason("");
                      }}
                      disabled={actionLoading === c.id}
                      className="px-4 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-xl text-xs font-extrabold uppercase tracking-wider font-montserrat flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-base">edit_note</span>
                      Sugerencias / Observaciones
                    </button>
                    <button
                      onClick={() => {
                        setRejectedId(c.id);
                        setIsPermanentBlock(true);
                        setRejectionReason("Se ha superado el número de intentos permitidos o incumplimiento reiterado de las directrices.");
                      }}
                      disabled={actionLoading === c.id}
                      className="px-3.5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider font-montserrat flex items-center justify-center gap-1.5 transition shadow-sm disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-base">block</span>
                      Bloquear Definitivo
                    </button>
                  </>
                )}

                {c.status === "BORRADOR" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-xl flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-sm text-slate-400">edit_note</span>
                      En edición por el autor (Aún no enviado a revisión)
                    </span>
                    <button
                      onClick={() => handleApprove(c.id)}
                      disabled={actionLoading === c.id}
                      title="Autorizar directamente si el administrador conoce al maestro"
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold font-montserrat flex items-center gap-1 transition shadow-xs disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-sm">check</span>
                      Aprobar
                    </button>
                    <button
                      onClick={() => {
                        setRejectedId(c.id);
                        setIsPermanentBlock(true);
                        setRejectionReason("Solicitud bloqueada por administración.");
                      }}
                      disabled={actionLoading === c.id}
                      className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold font-montserrat flex items-center gap-1 transition disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-sm">block</span>
                      Bloquear
                    </button>
                  </div>
                )}

                {c.status === "RECHAZADO" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-xl flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-sm text-amber-700">hourglass_empty</span>
                      Esperando corrección del autor (Intento #{c.approvalAttempts + 1})
                    </span>
                    <button
                      onClick={() => handleApprove(c.id)}
                      disabled={actionLoading === c.id}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold font-montserrat flex items-center gap-1 transition shadow-xs disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-sm">check</span>
                      Aprobar
                    </button>
                    <button
                      onClick={() => {
                        setRejectedId(c.id);
                        setIsPermanentBlock(true);
                        setRejectionReason("Solicitud cerrada de forma definitiva tras evaluar intentos previos.");
                      }}
                      disabled={actionLoading === c.id}
                      className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-900 text-white rounded-xl text-xs font-bold font-montserrat flex items-center gap-1 transition disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-sm">block</span>
                      Bloquear Definitivo
                    </button>
                  </div>
                )}

                {(c.status === "PENDIENTE" || c.status === "BORRADOR" || c.status === "RECHAZADO") && (
                  <button
                    type="button"
                    onClick={() => openAdminDeactivateModal(c)}
                    disabled={actionLoading === c.id}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-rose-600 text-slate-700 hover:text-white border border-slate-200 rounded-xl text-xs font-bold font-montserrat flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-sm">person_remove</span>
                    Dar de Baja
                  </button>
                )}
              </div>
            </div>

            {/* SECCIÓN BIOGRÁFICA (ESPAÑOL E INGLÉS) */}
            <div className="p-4 bg-[#F0F3FF]/40 rounded-xl border border-black/5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#0071BC] text-lg">history_edu</span>
                  <span className="text-xs font-extrabold font-montserrat text-[#111C2D]">Ficha Biográfica del Autor</span>
                </div>
                <button
                  type="button"
                  onClick={() => openComposerEditorialModal(c)}
                  className="px-3 py-1.5 bg-white hover:bg-[#0071BC] text-[#0071BC] hover:text-white border border-[#0071BC]/25 rounded-xl text-[11px] font-bold font-montserrat transition shadow-2xs inline-flex items-center gap-1.5 cursor-pointer"
                  title="Corregir ortografía o redacción sin rechazar ni re-moderar el perfil"
                >
                  <span className="material-symbols-outlined text-sm">spellcheck</span>
                  <span>Editar Textos / Ortografía</span>
                </button>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="bg-white p-3.5 rounded-lg border border-black/5">
                  <span className="block font-bold text-[#111C2D] font-montserrat mb-1">🇨🇴 Biografía (Español):</span>
                  <p className="text-[#4C4546] leading-relaxed italic">
                    {c.bioEs ? `"${c.bioEs}"` : "Biografía en español no registrada aún."}
                  </p>
                </div>

                <div className="bg-white p-3.5 rounded-lg border border-black/5">
                  <span className="block font-bold text-[#111C2D] font-montserrat mb-1">🇺🇸 Biography (English):</span>
                  <p className="text-[#4C4546] leading-relaxed italic">
                    {c.bioEn ? `"${c.bioEn}"` : "English biography not registered yet."}
                  </p>
                </div>
              </div>
            </div>

            {/* SECCIÓN DE COMISIÓN INDIVIDUALIZADA */}
            <div className="p-4 bg-amber-50/50 rounded-xl border border-amber-200/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold font-montserrat text-[#111C2D]">Comisión de Plataforma para este Autor:</span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-black font-mono ${
                    c.customCommission !== null || c.customCommissionFixed !== null ? "bg-[#0071BC] text-white" : "bg-[#FBB03B]/30 text-[#111C2D]"
                  }`}>
                    {c.effectiveCommission}%{c.effectiveCommissionFixed > 0 ? ` + $${c.effectiveCommissionFixed.toLocaleString("es-CO")} COP` : ""}
                  </span>
                  <span className="text-[11px] text-[#4C4546] font-medium">
                    ({c.customCommission !== null || c.customCommissionFixed !== null ? "Tasa personalizada" : "Heredada de la tasa general"})
                  </span>
                </div>
                <p className="text-[11px] text-[#4C4546] mt-0.5">
                  El autor recibe el <strong>{100 - c.effectiveCommission}%{c.effectiveCommissionFixed > 0 ? ` - $${c.effectiveCommissionFixed.toLocaleString("es-CO")} COP` : ""}</strong> por cada venta de sus partituras.
                </p>
              </div>

              {editingCommissionId === c.id ? (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 self-start lg:self-auto">
                  <div className="flex items-center gap-2">
                    <div className="relative w-24">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        placeholder={defaultCommission.toString()}
                        value={commissionValueInput}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const clean = e.target.value.replace(/^0+(?=\d)/, "");
                          e.target.value = clean;
                          setCommissionValueInput(clean);
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-black/20 rounded-lg text-xs font-mono font-bold text-center"
                        title="Porcentaje de comisión (%)"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-[#4C4546]">%</span>
                    </div>
                    <div className="relative w-32">
                      <input
                        type="number"
                        min="0"
                        step="500"
                        placeholder={defaultCommissionFixed.toString()}
                        value={commissionFixedInput}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => {
                          const clean = e.target.value.replace(/^0+(?=\d)/, "");
                          e.target.value = clean;
                          setCommissionFixedInput(clean);
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-black/20 rounded-lg text-xs font-mono font-bold text-center"
                        title="Valor fijo por descarga en COP"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-[#4C4546]">COP</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleSaveComposerCommission(c.id)}
                      disabled={actionLoading === c.id}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold font-montserrat cursor-pointer"
                    >
                      Guardar
                    </button>
                    <button
                      onClick={() => {
                        setEditingCommissionId(null);
                        setCommissionValueInput("");
                        setCommissionFixedInput("");
                      }}
                      className="px-2.5 py-1.5 text-xs text-[#4C4546] hover:text-[#111C2D] cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setEditingCommissionId(c.id);
                    setCommissionValueInput(c.customCommission !== null ? c.customCommission.toString() : "");
                    setCommissionFixedInput(c.customCommissionFixed !== null && c.customCommissionFixed !== undefined ? c.customCommissionFixed.toString() : "");
                  }}
                  className="px-3.5 py-1.5 bg-white hover:bg-[#111C2D] text-[#111C2D] hover:text-white border border-black/10 rounded-xl text-xs font-bold font-montserrat transition shadow-2xs inline-flex items-center gap-1 self-start lg:self-auto cursor-pointer"
                >
                  <span className="material-symbols-outlined text-sm">edit</span>
                  {c.customCommission !== null || c.customCommissionFixed !== null ? "Modificar Comisión" : "Asignar Comisión Especial"}
                </button>
              )}
            </div>

            {/* Detalles Fiscales y Bancarios */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs text-[#4C4546] bg-[#F0F3FF]/60 p-4 rounded-xl border border-black/5">
              <div>
                <span className="block font-bold text-[#111C2D] font-montserrat">Documento de Identidad:</span>
                <span className="font-mono text-[#111C2D]">{c.docType} {c.docNumber}</span>
              </div>
              <div>
                <span className="block font-bold text-[#111C2D] font-montserrat">Ubicación / Región:</span>
                <span>{c.city}, {c.country}</span>
              </div>
              <div>
                <span className="block font-bold text-[#111C2D] font-montserrat">Cuenta Bancaria para Pagos:</span>
                <span className="font-mono">{c.bankName} ({c.accountType}) - {c.accountNumber}</span>
              </div>
              <div>
                <span className="block font-bold text-[#111C2D] font-montserrat">Titular de la Cuenta:</span>
                <span className="font-semibold text-[#111C2D]">{c.accountHolder}</span>
              </div>
            </div>

          </div>
        ))}
      </div>

      {/* Modal Flotante de Rechazo con Observaciones o Bloqueo Definitivo */}
      {rejectedId && (
        <div 
          onClick={() => {
            setRejectedId(null);
            setRejectionReason("");
            setIsPermanentBlock(false);
          }}
          className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
        >
          {(() => {
            const selectedComposer = composersList.find(c => c.id === rejectedId);
            if (!selectedComposer) return null;

            return (
              <div 
                onClick={(e) => e.stopPropagation()}
                className={`relative max-w-lg w-full rounded-3xl p-6 sm:p-7 shadow-2xl border space-y-4 animate-in zoom-in-95 duration-150 ${
                  isPermanentBlock 
                    ? "bg-[#18181B] border-zinc-700 text-white" 
                    : "bg-white border-black/10 text-[#111C2D]"
                }`}
              >
                {/* Header del Modal */}
                <div className="flex items-start justify-between gap-3 border-b pb-4 border-black/5">
                  <div className="flex items-center gap-3">
                    <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                      isPermanentBlock ? "bg-rose-950/80 text-rose-400 border border-rose-800" : "bg-amber-100 text-amber-800 border border-amber-200"
                    }`}>
                      <span className="material-symbols-outlined text-2xl">
                        {isPermanentBlock ? "block" : "edit_note"}
                      </span>
                    </div>
                    <div>
                      <h3 className="text-base font-black font-montserrat">
                        {isPermanentBlock 
                          ? "Bloqueo Definitivo de Acceso" 
                          : "Enviar Sugerencias de Corrección al Autor"}
                      </h3>
                      <p className={`text-xs ${isPermanentBlock ? "text-zinc-400" : "text-[#4C4546]"}`}>
                        Compositor: <strong>{selectedComposer.name}</strong> • Intento Evaluado #{selectedComposer.approvalAttempts}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setRejectedId(null);
                      setRejectionReason("");
                      setIsPermanentBlock(false);
                    }}
                    className={`p-1.5 rounded-xl hover:bg-black/5 transition cursor-pointer ${isPermanentBlock ? "text-zinc-400 hover:text-white" : "text-gray-400 hover:text-gray-600"}`}
                  >
                    <span className="material-symbols-outlined text-xl">close</span>
                  </button>
                </div>

                {/* Switch / Toggle Modo */}
                <div className={`p-2.5 rounded-xl flex items-center justify-between text-xs ${
                  isPermanentBlock ? "bg-zinc-800/80 border border-zinc-700" : "bg-amber-50 border border-amber-200"
                }`}>
                  <span className="font-semibold text-[11px]">
                    {isPermanentBlock ? "Modo: Bloqueo Definitivo Permanente" : `Modo: Sugerencias de Corrección (Habilitará el reenvío para Intento #${(selectedComposer.approvalAttempts || 0) + 1})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPermanentBlock(!isPermanentBlock);
                      if (!isPermanentBlock && !rejectionReason) {
                        setRejectionReason("Se ha superado el número de intentos permitidos para subsanar los requisitos curatoriales de la plataforma.");
                      } else if (isPermanentBlock) {
                        setRejectionReason("");
                      }
                    }}
                    className={`px-3 py-1 rounded-lg font-bold text-[11px] transition cursor-pointer ${
                      isPermanentBlock 
                        ? "bg-amber-400 text-black hover:bg-amber-300" 
                        : "bg-rose-600 text-white hover:bg-rose-700"
                    }`}
                  >
                    {isPermanentBlock ? "Cambiar a Sugerencias" : "Cambiar a Bloqueo"}
                  </button>
                </div>

                {/* Error de Validación en Modal */}
                {modalValidationError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2 animate-in fade-in">
                    <span className="material-symbols-outlined text-base text-rose-600">error</span>
                    <span>{modalValidationError}</span>
                  </div>
                )}

                {/* Explicación */}
                <p className={`text-xs leading-relaxed ${isPermanentBlock ? "text-zinc-300" : "text-[#4C4546]"}`}>
                  {isPermanentBlock
                    ? "Esta acción deniega la postulación de forma PERMANENTE. Se notificará formalmente al autor por correo que su solicitud definitiva no ha sido aceptada y no podrá reenviar su perfil."
                    : `Escribe las sugerencias u observaciones exactas que el compositor debe corregir (fotografía, biografía o datos bancarios). Se le notificará por correo, se volverá a habilitar su botón para enviar de nuevo a revisión para el Intento #${(selectedComposer.approvalAttempts || 0) + 1} y se bloqueará nuevamente en cuanto el autor lo envíe hasta tu próxima acción o aprobación.`}
                </p>

                {/* Confirmación explícita de Bloqueo Permanente */}
                {confirmingBlock && (
                  <div className="p-4 bg-rose-950/90 border border-rose-700 rounded-2xl space-y-2 text-xs text-rose-200 animate-in fade-in">
                    <div className="flex items-center gap-2 text-white font-bold">
                      <span className="material-symbols-outlined text-rose-400">warning</span>
                      <span>¿Confirmas el bloqueo permanente e irreversible?</span>
                    </div>
                    <p className="text-[11px] text-rose-300 leading-relaxed">
                      El compositor no podrá volver a postularse a la plataforma y se inactivarán sus partituras registradas.
                    </p>
                  </div>
                )}

                {/* Textarea */}
                <div>
                  <label className={`block text-xs font-bold font-montserrat mb-1.5 ${isPermanentBlock ? "text-zinc-300" : "text-[#111C2D]"}`}>
                    {isPermanentBlock ? "Motivo del bloqueo definitivo:" : "Sugerencias u observaciones a corregir (se notificarán al correo):"}
                  </label>
                  <textarea
                    rows={4}
                    autoFocus
                    value={rejectionReason}
                    onChange={(e) => {
                      setRejectionReason(e.target.value);
                      if (modalValidationError) setModalValidationError(null);
                    }}
                    placeholder={
                      isPermanentBlock
                        ? "Ej: Se ha superado el límite de intentos permitidos sin subsanar las observaciones curatoriales..."
                        : "Ej: Por favor adjunta una fotografía con fondo neutro y mayor nitidez, y completa la biografía en español..."
                    }
                    className={`w-full rounded-2xl p-3.5 text-xs focus:outline-none transition ${
                      isPermanentBlock
                        ? "bg-zinc-800 border border-zinc-600 text-white placeholder-zinc-500 focus:ring-2 focus:ring-rose-500"
                        : "bg-[#F0F3FF]/70 border border-black/10 text-[#111C2D] placeholder-gray-400 focus:bg-white focus:ring-2 focus:ring-[#0071BC]"
                    }`}
                  />
                </div>

                {/* Footer Botones */}
                <div className="flex justify-end items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRejectedId(null);
                      setRejectionReason("");
                      setIsPermanentBlock(false);
                      setConfirmingBlock(false);
                      setModalValidationError(null);
                    }}
                    className={`px-4 py-2 text-xs font-bold hover:underline font-montserrat ${
                      isPermanentBlock ? "text-zinc-400 hover:text-white" : "text-[#4C4546]"
                    }`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRejectSubmit(selectedComposer.id, isPermanentBlock)}
                    disabled={actionLoading === selectedComposer.id}
                    className={`px-5 py-2.5 font-extrabold text-xs uppercase tracking-wider rounded-xl transition font-montserrat shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                      isPermanentBlock
                        ? "bg-rose-600 hover:bg-rose-700 text-white"
                        : "bg-[#0071BC] hover:bg-[#005c99] text-white"
                    }`}
                  >
                    <span className="material-symbols-outlined text-base">
                      {isPermanentBlock ? (confirmingBlock ? "gavel" : "block") : "send"}
                    </span>
                    {actionLoading === selectedComposer.id
                      ? "Procesando..."
                      : isPermanentBlock
                      ? (confirmingBlock ? "Sí, Proceder con el Bloqueo" : "Confirmar Bloqueo Definitivo")
                      : "Enviar Sugerencias al Autor"}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Toast Notification Flotante con Diseño Premium */}
      {toast && (
        <div className="fixed top-6 right-6 z-[10000] max-w-md w-full animate-in slide-in-from-top-4 fade-in duration-300">
          <div className={`p-4 rounded-2xl shadow-2xl border flex items-start gap-3.5 backdrop-blur-md ${
            toast.type === "success" 
              ? "bg-emerald-950/90 border-emerald-500/50 text-emerald-100" 
              : toast.type === "error"
              ? "bg-rose-950/90 border-rose-500/50 text-rose-100"
              : toast.type === "warning"
              ? "bg-amber-950/90 border-amber-500/50 text-amber-100"
              : "bg-blue-950/90 border-blue-500/50 text-blue-100"
          }`}>
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              toast.type === "success" ? "bg-emerald-500 text-white" :
              toast.type === "error" ? "bg-rose-600 text-white" :
              toast.type === "warning" ? "bg-amber-500 text-black" : "bg-blue-500 text-white"
            }`}>
              <span className="material-symbols-outlined text-xl">
                {toast.type === "success" ? "check_circle" : toast.type === "error" ? "cancel" : toast.type === "warning" ? "warning" : "info"}
              </span>
            </div>

            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-black uppercase tracking-wider font-montserrat">{toast.title}</h4>
              <p className="text-xs mt-0.5 leading-relaxed opacity-90">{toast.message}</p>
            </div>

            <button
              onClick={() => setToast(null)}
              className="p-1 rounded-lg opacity-70 hover:opacity-100 transition cursor-pointer"
            >
              <span className="material-symbols-outlined text-base">close</span>
            </button>
          </div>
        </div>
      )}

      {/* Modal de Edición Editorial / Ortográfica del Compositor */}
      {editingComposerText && (
        <div
          onClick={() => !savingEditorial && setEditingComposerText(null)}
          className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl p-6 sm:p-8 max-w-2xl w-full border border-slate-200 shadow-2xl space-y-5 my-8 text-[#111C2D]"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-black font-montserrat text-[#111C2D] flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#0071BC]">spellcheck</span>
                  <span>Edición Editorial del Perfil</span>
                </h3>
                <p className="text-xs text-[#4C4546] mt-0.5">
                  Corrige errores de ortografía o redacción directamente sin rechazar ni reiniciar la moderación.
                </p>
              </div>
              <button
                type="button"
                disabled={savingEditorial}
                onClick={() => setEditingComposerText(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleSaveComposerEditorial} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Nombres
                  </label>
                  <input
                    type="text"
                    required
                    value={editFirstName}
                    onChange={(e) => setEditFirstName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Apellidos
                  </label>
                  <input
                    type="text"
                    required
                    value={editLastName}
                    onChange={(e) => setEditLastName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Nombre Artístico / Seudónimo
                  </label>
                  <input
                    type="text"
                    value={editArtisticName}
                    onChange={(e) => setEditArtisticName(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Ciudad / Región
                  </label>
                  <input
                    type="text"
                    value={editRegion}
                    onChange={(e) => setEditRegion(e.target.value)}
                    placeholder="ej. Bogotá, Medellín..."
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                  🇨🇴 Biografía (Español)
                </label>
                <textarea
                  rows={5}
                  value={editBioEs}
                  onChange={(e) => setEditBioEs(e.target.value)}
                  placeholder="Biografía del compositor en español..."
                  className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC] leading-relaxed"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="block font-bold text-[#111C2D] font-montserrat">
                    🇺🇸 Biography (English)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0071BC] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editAutoTranslateEn}
                      onChange={(e) => setEditAutoTranslateEn(e.target.checked)}
                      className="rounded border-slate-300 text-[#0071BC] focus:ring-[#0071BC]"
                    />
                    <span>Re-traducir automáticamente desde Español al guardar</span>
                  </label>
                </div>
                <textarea
                  rows={4}
                  value={editBioEn}
                  disabled={editAutoTranslateEn}
                  onChange={(e) => setEditBioEn(e.target.value)}
                  placeholder={
                    editAutoTranslateEn
                      ? "Se generará automáticamente a partir del texto en español al guardar..."
                      : "Biografía en inglés..."
                  }
                  className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC] leading-relaxed disabled:opacity-60"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  disabled={savingEditorial}
                  onClick={() => setEditingComposerText(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 font-bold text-slate-700 hover:bg-slate-50 font-montserrat cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEditorial}
                  className="px-5 py-2.5 bg-[#0071BC] hover:bg-[#005a96] text-white font-extrabold rounded-xl transition font-montserrat inline-flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-50"
                >
                  {savingEditorial ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-sm">save</span>
                      <span>Guardar Correcciones</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Baja de Cuenta de Compositor (Encuesta de Motivos para Métricas) */}
      {deactivatingComposer && (
        <div
          onClick={() => !isDeactivating && setDeactivatingComposer(null)}
          className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl p-6 sm:p-8 max-w-xl w-full border border-rose-200 shadow-2xl space-y-5 my-8 text-[#111C2D]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 border border-rose-200">
                  <span className="material-symbols-outlined text-2xl">person_off</span>
                </div>
                <div>
                  <h3 className="text-lg font-black font-montserrat text-[#111C2D]">
                    Dar de Baja Cuenta de Compositor
                  </h3>
                  <p className="text-xs text-[#4C4546]">
                    Compositor: <strong>{deactivatingComposer.name}</strong> ({deactivatingComposer.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeactivating}
                onClick={() => setDeactivatingComposer(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-blue-50/80 border border-blue-200/80 text-xs text-blue-950 flex items-start gap-2.5 leading-relaxed">
              <span className="material-symbols-outlined text-[#0071BC] text-lg shrink-0 mt-0.5">verified_user</span>
              <span>
                <strong>Despublicación segura:</strong> El perfil del compositor y todas sus partituras activas se retirarán de inmediato de la tienda pública.{" "}
                <strong>Los usuarios que ya compraron obras de este compositor conservarán acceso garantizado para descargarlas.</strong>
              </span>
            </div>

            <form onSubmit={handleConfirmAdminDeactivate} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-extrabold font-montserrat text-[#111C2D]">
                  Selecciona el motivo de la baja (quedará registrado para métricas) *
                </label>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {ADMIN_DEACTIVATION_REASONS.map((opt) => {
                    const selected = deactivateReasonCode === opt.code;
                    return (
                      <label
                        key={opt.code}
                        className={`flex items-center gap-3 p-3 rounded-xl border text-xs cursor-pointer transition ${
                          selected
                            ? "bg-rose-50/80 border-rose-400 text-[#111C2D] font-bold shadow-2xs"
                            : "bg-[#F0F3FF]/50 border-black/5 text-[#4C4546] hover:bg-[#F0F3FF]"
                        }`}
                      >
                        <input
                          type="radio"
                          name="admin_deactivation_reason"
                          value={opt.code}
                          checked={selected}
                          onChange={() => {
                            setDeactivateReasonCode(opt.code);
                            setDeactivateError(null);
                          }}
                          className="w-4 h-4 text-rose-600 focus:ring-rose-500 cursor-pointer shrink-0"
                        />
                        <span>{opt.label_es}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {deactivateReasonCode && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold font-montserrat text-[#111C2D]">
                    {deactivateReasonCode === "OTHER"
                      ? "Especifica el motivo de la baja *"
                      : "Observaciones adicionales (opcional)"}
                  </label>
                  <textarea
                    rows={3}
                    required={deactivateReasonCode === "OTHER"}
                    value={deactivateReasonDetail}
                    onChange={(e) => {
                      setDeactivateReasonDetail(e.target.value);
                      if (deactivateError) setDeactivateError(null);
                    }}
                    placeholder={
                      deactivateReasonCode === "OTHER"
                        ? "Describe el motivo específico de la baja de esta cuenta..."
                        : "Notas adicionales o detalles para el historial y notificación al compositor..."
                    }
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl text-xs text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>
              )}

              {deactivateError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <span className="material-symbols-outlined text-base text-rose-600">error</span>
                  <span>{deactivateError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isDeactivating}
                  onClick={() => setDeactivatingComposer(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 font-montserrat cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isDeactivating}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition font-montserrat inline-flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-50"
                >
                  {isDeactivating ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Procesando baja...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-base">person_off</span>
                      <span>Confirmar Baja y Despublicar</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Zoom para Foto de Perfil */}
      {expandedPhotoUrl && (
        <div
          onClick={() => setExpandedPhotoUrl(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs cursor-zoom-out animate-in fade-in"
        >
          <div className="relative max-w-lg w-full bg-white rounded-2xl overflow-hidden shadow-2xl p-2" onClick={(e) => e.stopPropagation()}>
            <img src={expandedPhotoUrl} alt="Foto de autor" className="w-full h-auto max-h-[70vh] object-contain rounded-xl" />
            <div className="p-4 flex items-center justify-between">
              <span className="text-xs font-bold text-[#111C2D] font-montserrat">Fotografía Oficial (Cloudflare R2)</span>
              <button
                onClick={() => setExpandedPhotoUrl(null)}
                className="px-3 py-1.5 bg-[#111C2D] text-white text-xs font-bold rounded-lg"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
