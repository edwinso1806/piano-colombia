"use client";

import Link from "next/link";
import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import {
  getComposerScoresApi,
  updateScoreApi,
  unpublishScoreComposerApi,
  uploadFileApi,
  getComposerPayoutsApi,
  updateComposerProfileApi,
  resolveMediaUrl,
} from "@/lib/api-client";
import { useAlert } from "@/context/AlertContext";
import { generateScoreBlurredPreviews } from "@/lib/pdf-preview-generator";
import {
  getUsdCopExchangeRate,
  convertCopToUsd,
  convertUsdToCop,
} from "@/lib/exchange-rate-service";

function CompositorDashboardContent() {
  const { composer, loginComposer } = useAuth();
  const { t, language } = useLanguage();
  const { showAlert } = useAlert();
  const isEn = language === "en";
  const searchParams = useSearchParams();

  const [activeMainTab, setActiveMainTab] = useState<"metricas" | "partituras">("metricas");
  const [scoreFilter, setScoreFilter] = useState<"todas" | "publicadas" | "revision" | "rechazadas" | "despublicadas">("todas");
  const [searchQuery, setSearchQuery] = useState("");
  const [scores, setScores] = useState<any[]>([]);
  const [loadingScores, setLoadingScores] = useState(true);

  // Unpublish Modal State
  const [unpublishingScore, setUnpublishingScore] = useState<any | null>(null);
  const [unpublishReason, setUnpublishReason] = useState("");
  const [isUnpublishing, setIsUnpublishing] = useState(false);

  // Datos financieros reales de ventas y regalías
  const [financialSummary, setFinancialSummary] = useState({
    totalSalesCount: 0,
    totalGrossSalesCOP: 0,
    totalNetRoyaltiesCOP: 0,
    lifetimeDisbursedCOP: 0,
    pendingBalanceCOP: 0,
  });
  const [commissionPercentage, setCommissionPercentage] = useState(15);

  // Exchange rate (TRM)
  const [usdRate, setUsdRate] = useState<number>(3900);

  // Edit/Correction Modal State
  const [editingScore, setEditingScore] = useState<any | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editDifficulty, setEditDifficulty] = useState("");
  const [editPriceCOP, setEditPriceCOP] = useState(45000);
  const [editPriceUSD, setEditPriceUSD] = useState(12);
  const [editAudioLink, setEditAudioLink] = useState("");
  const [editInstrumentation, setEditInstrumentation] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPagesCount, setEditPagesCount] = useState(4);
  const [editPdfFile, setEditPdfFile] = useState<File | null>(null);
  const [editPreviewImages, setEditPreviewImages] = useState<string[]>([]);
  const [isProcessingEditPdf, setIsProcessingEditPdf] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const editFileInputRef = useRef<HTMLInputElement>(null);
  const dashboardPhotoInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  const handleDashboardPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      showAlert({
        type: "error",
        title: isEn ? "Invalid Format" : "Formato no válido",
        message: isEn ? "Please select a JPG, PNG, or WebP image." : "Por favor selecciona un archivo de imagen válido (JPG, PNG o WebP).",
      });
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      showAlert({
        type: "error",
        title: isEn ? "File Too Large" : "Archivo demasiado pesado",
        message: isEn ? "The image must not exceed 25MB." : "La imagen no debe superar los 25MB.",
      });
      return;
    }

    setIsUploadingPhoto(true);

    try {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = async () => {
        try {
          const uploadRes = await uploadFileApi({
            base64: reader.result as string,
            fileName: file.name,
            fileType: file.type,
            folder: "composers/photos",
          });

          if (uploadRes && uploadRes.url) {
            const newUrl = uploadRes.url;
            const saveRes = await updateComposerProfileApi({
              id: composer?.id,
              email: composer?.email,
              photo_url: newUrl,
            });

            if (saveRes?.composer) {
              loginComposer({
                ...composer,
                ...saveRes.composer,
                photo_url: saveRes.composer.photo_url || newUrl,
              });
            } else if (composer) {
              loginComposer({
                ...composer,
                photo_url: newUrl,
              });
            }

            showAlert({
              type: "success",
              title: isEn ? "Photo Updated" : "Foto Guardada",
              message: isEn ? "Your profile photo has been updated successfully!" : "¡Fotografía de autor actualizada y guardada con éxito!",
            });
          }
        } catch (uploadErr: any) {
          console.error("Error al subir foto:", uploadErr);
          showAlert({
            type: "error",
            title: isEn ? "Upload Failed" : "Error al subir",
            message: uploadErr.message || "Error al guardar foto en Cloudflare R2",
          });
        } finally {
          setIsUploadingPhoto(false);
        }
      };
    } catch (err: any) {
      setIsUploadingPhoto(false);
      showAlert({
        type: "error",
        title: isEn ? "Error" : "Error al procesar",
        message: err.message,
      });
    }
  };

  // Load TRM rate on mount
  useEffect(() => {
    async function fetchTrm() {
      const { rate } = await getUsdCopExchangeRate();
      setUsdRate(rate);
    }
    fetchTrm();
  }, []);

  const openEditModal = (score: any) => {
    const initialCop = score.price_cop !== undefined && score.price_cop !== null ? Number(score.price_cop) : 45000;
    const initialUsd =
      initialCop === 0
        ? 0
        : score.price_usd !== undefined && score.price_usd !== null
        ? Number(score.price_usd)
        : convertCopToUsd(initialCop, usdRate);

    setEditingScore(score);
    setEditTitle(score.title || "");
    setEditCategory(score.genre || "Pasillo");
    setEditDifficulty(score.difficulty || "Intermedio");
    setEditPriceCOP(initialCop);
    setEditPriceUSD(initialUsd);
    setEditAudioLink(score.audio_sample_url || score.audio_preview_url || "");
    setEditInstrumentation(score.instrumentation || "");
    setEditDescription(score.description_es || score.description || "");
    setEditPagesCount(score.pages_count || 4);
    setEditPdfFile(null);
    setEditPreviewImages(score.preview_images || []);
    setEditError(null);
  };

  const handleEditPdfSelected = async (file: File) => {
    if (!file) return;
    setEditPdfFile(file);
    setIsProcessingEditPdf(true);
    try {
      const { previewImages: generatedImages, pagesCount: count } = await generateScoreBlurredPreviews(
        file,
        editTitle || file.name
      );
      setEditPreviewImages(generatedImages);
      if (count > 0) setEditPagesCount(count);
    } catch (err: any) {
      console.warn("Aviso generando previas en edición:", err.message);
    } finally {
      setIsProcessingEditPdf(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingScore) return;
    setEditError(null);
    setIsSavingEdit(true);

    try {
      let masterPdfUrl = editingScore.original_pdf_url;
      let previewPdfUrl = editingScore.preview_pdf_url;
      let newPreviews = editPreviewImages;

      // Si se seleccionó un nuevo PDF maestro, subirlo a Cloudflare R2 y subir sus imágenes de vista previa difuminadas a Cloudflare R2
      if (editPdfFile) {
        const fileBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error("Error al leer el archivo PDF local."));
          reader.readAsDataURL(editPdfFile);
        });

        const uploadRes = await uploadFileApi({
          base64: fileBase64,
          fileName: editPdfFile.name,
          fileType: editPdfFile.type || "application/pdf",
          folder: "master-scores",
        });

        if (!uploadRes || (!uploadRes.url && !uploadRes.key)) {
          throw new Error("No se pudo subir el nuevo archivo PDF a Cloudflare R2.");
        }

        masterPdfUrl = uploadRes.url || `/store/media?key=${encodeURIComponent(uploadRes.key)}`;
        previewPdfUrl = masterPdfUrl;

        // Subir a Cloudflare R2 cada una de las imágenes de muestra difuminadas recién generadas
        if (editPreviewImages.length > 0) {
          const uploadedPreviews: string[] = [];
          for (let i = 0; i < editPreviewImages.length; i++) {
            const imgData = editPreviewImages[i];
            if (imgData.startsWith("data:image/")) {
              const previewUploadRes = await uploadFileApi({
                base64: imgData,
                fileName: `preview_page_${i + 1}_${Date.now()}.png`,
                fileType: "image/png",
                folder: "previews",
              });
              if (previewUploadRes && (previewUploadRes.url || previewUploadRes.key)) {
                uploadedPreviews.push(
                  previewUploadRes.url || `/store/media?key=${encodeURIComponent(previewUploadRes.key)}`
                );
              } else {
                uploadedPreviews.push(imgData);
              }
            } else {
              uploadedPreviews.push(imgData);
            }
          }
          newPreviews = uploadedPreviews;
        }
      }

      await updateScoreApi(editingScore.id, {
        title: editTitle,
        genre: editCategory,
        difficulty: editDifficulty,
        price_cop: editPriceCOP,
        price_usd: editPriceCOP === 0 ? 0 : editPriceUSD,
        audio_preview_url: editAudioLink || null,
        description: editDescription || null,
        instrumentation: editInstrumentation.trim() || null,
        pages_count: editPagesCount,
        preview_images: newPreviews,
        original_pdf_url: masterPdfUrl,
        preview_pdf_url: previewPdfUrl,
      });

      const wasApproved = editingScore.status === "APPROVED";
      setFeedbackMsg({
        type: "success",
        text: wasApproved
          ? `✅ Obra "${editTitle}" actualizada. Debido a los cambios, ha entrado en estado "En Revisión" y volverá a la tienda cuando sea aprobada por los moderadores.`
          : `✅ Obra "${editTitle}" actualizada y reenviada a revisión técnica. Se notificó al equipo de curaduría.`,
      });
      setEditingScore(null);

      // Re-cargar lista de partituras desde la base de datos
      if (composer?.id || composer?.email) {
        const data = await getComposerScoresApi(composer?.id, undefined, composer?.email);
        setScores(Array.isArray(data) ? data : data?.scores || []);
      }
    } catch (err: any) {
      setEditError(err.message || "Error al actualizar la partitura.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmUnpublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unpublishingScore) return;
    if (!unpublishReason.trim()) {
      showAlert({
        type: "error",
        title: isEn ? "Reason Required" : "Motivo requerido",
        message: isEn ? "Please provide a reason for unpublishing the score." : "Por favor ingresa el motivo por el cual retiras la obra de la tienda.",
      });
      return;
    }

    setIsUnpublishing(true);
    try {
      const res = await unpublishScoreComposerApi(
        unpublishingScore.slug || unpublishingScore.id,
        unpublishReason.trim(),
        composer?.id
      );
      setFeedbackMsg({
        type: "success",
        text: res.message || (isEn ? `Score "${unpublishingScore.title}" unpublished from store.` : `Partitura "${unpublishingScore.title}" retirada de la tienda.`),
      });
      setUnpublishingScore(null);
      setUnpublishReason("");

      // Re-cargar lista de partituras
      if (composer?.id || composer?.email) {
        const data = await getComposerScoresApi(composer?.id, undefined, composer?.email);
        setScores(Array.isArray(data) ? data : data?.scores || []);
      }
    } catch (err: any) {
      showAlert({
        type: "error",
        title: isEn ? "Error" : "Error al retirar de la tienda",
        message: err.message || (isEn ? "Could not unpublish the score." : "No se pudo retirar la partitura de la tienda."),
      });
    } finally {
      setIsUnpublishing(false);
    }
  };

  // Leer parámetros de URL (?tab=partituras&filter=revision)
  useEffect(() => {
    const tab = searchParams.get("tab");
    const filter = searchParams.get("filter");
    if (tab === "partituras" || tab === "scores") {
      setActiveMainTab("partituras");
    }
    if (filter === "revision") {
      setScoreFilter("revision");
    } else if (filter === "publicadas") {
      setScoreFilter("publicadas");
    } else if (filter === "rechazadas") {
      setScoreFilter("rechazadas");
    }
  }, [searchParams]);

  // Cargar partituras reales y finanzas reales del compositor desde PostgreSQL (independientes para que un fallo en pagos jamás oculte las partituras)
  const loadComposerData = async (silent = false) => {
    if (!composer?.id && !composer?.email) {
      if (!silent) setLoadingScores(false);
      return;
    }
    if (!silent) setLoadingScores(true);
    try {
      const composerIdOrEmail = composer.id || composer.email;
      const [scoresResult, payoutsResult] = await Promise.allSettled([
        getComposerScoresApi(composer.id, undefined, composer.email),
        getComposerPayoutsApi(composerIdOrEmail),
      ]);

      if (scoresResult.status === "fulfilled") {
        const list = Array.isArray(scoresResult.value) ? scoresResult.value : [];
        setScores(list);
      } else {
        console.warn("Error cargando partituras del compositor:", scoresResult.reason);
      }

      if (payoutsResult.status === "fulfilled" && payoutsResult.value && payoutsResult.value.success) {
        if (payoutsResult.value.summary) {
          setFinancialSummary(payoutsResult.value.summary);
        }
        if (payoutsResult.value.composer?.commissionPercentage !== undefined) {
          setCommissionPercentage(payoutsResult.value.composer.commissionPercentage);
        }
      } else if (payoutsResult.status === "rejected") {
        console.warn("Aviso cargando liquidaciones del compositor:", payoutsResult.reason);
      }
    } catch (err) {
      console.warn("Error cargando datos del panel del compositor:", err);
    } finally {
      if (!silent) setLoadingScores(false);
    }
  };

  useEffect(() => {
    loadComposerData(false);
  }, [composer?.id, composer?.email, activeMainTab]);

  useEffect(() => {
    const onFocus = () => loadComposerData(true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [composer?.id, composer?.email]);

  const activeName =
    composer?.artistic_name ||
    (composer?.first_name ? `${composer.first_name} ${composer.last_name || ""}`.trim() : "Compositor");
  const activeEmail = composer?.email || "";
  const initials = (activeName || "PC")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const publishedScores = scores.filter((s) => s.status === "APPROVED");
  const inReviewScores = scores.filter((s) => s.status === "IN_REVIEW");
  const rejectedScores = scores.filter((s) => s.status === "REJECTED");
  const archivedScores = scores.filter((s) => s.status === "ARCHIVED");

  const filteredScores = scores.filter((score) => {
    const title = (score.title || "").toLowerCase();
    const genre = (score.genre || "").toLowerCase();
    const query = searchQuery.toLowerCase();
    const matchesQuery = title.includes(query) || genre.includes(query);

    if (scoreFilter === "publicadas") return matchesQuery && score.status === "APPROVED";
    if (scoreFilter === "revision") return matchesQuery && score.status === "IN_REVIEW";
    if (scoreFilter === "rechazadas") return matchesQuery && score.status === "REJECTED";
    if (scoreFilter === "despublicadas") return matchesQuery && score.status === "ARCHIVED";
    return matchesQuery;
  });

  // Métricas reales calculadas desde la base de datos
  const totalApproved = publishedScores.length;
  const totalSales = financialSummary.totalSalesCount;
  const netRoyalties = financialSummary.pendingBalanceCOP;
  const composerParticipationPercentage = 100 - commissionPercentage;

  return (
    <div className="space-y-8 text-[#111C2D]">
      {/* 1. Header Hero Compositor con Datos Reales de BD */}
      <section className="relative p-6 lg:p-8 bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] overflow-hidden">
        <div className="absolute -right-20 -top-24 w-96 h-96 bg-gradient-to-br from-[#FBB03B]/20 via-[#0071BC]/20 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
            <div className="relative shrink-0 group">
              <div
                onClick={() => dashboardPhotoInputRef.current?.click()}
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-[#FBB03B] shadow-md bg-[#111C2D] flex items-center justify-center font-montserrat font-black text-2xl text-white relative cursor-pointer"
                title={isEn ? "Click to change profile picture" : "Haz clic para cambiar tu fotografía oficial"}
              >
                {composer?.photo_url ? (
                  <img src={resolveMediaUrl(composer.photo_url)} alt={activeName} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                ) : (
                  <span>{initials}</span>
                )}

                {/* Overlay para cambiar foto */}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white text-[10px] font-bold">
                  {isUploadingPhoto ? (
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-base">photo_camera</span>
                      <span className="text-[9px] font-montserrat uppercase">{isEn ? "Change" : "Cambiar"}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Botón flotante cámara */}
              <button
                type="button"
                onClick={() => dashboardPhotoInputRef.current?.click()}
                disabled={isUploadingPhoto}
                className="absolute -bottom-1 -right-1 flex items-center justify-center p-1.5 bg-white hover:bg-[#F0F3FF] rounded-full shadow-md border border-black/10 transition cursor-pointer"
                title={isEn ? "Change profile picture" : "Cambiar foto de perfil"}
              >
                <span className="material-symbols-outlined text-[#0071BC] text-sm">
                  photo_camera
                </span>
              </button>

              <input
                type="file"
                ref={dashboardPhotoInputRef}
                onChange={handleDashboardPhotoChange}
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
              />
            </div>

            <div className="flex flex-col min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h1 className="font-montserrat text-2xl md:text-3xl font-black text-[#111C2D] tracking-tight">
                  {activeName}
                </h1>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#F0F3FF] border border-[#0071BC]/10 rounded-full">
                  <div className="flex items-center gap-0.5">
                    <span className="h-3 w-1 bg-[#111C2D] rounded-full"></span>
                    <span className="h-3 w-1 bg-[#FBB03B] rounded-full"></span>
                    <span className="h-3 w-1 bg-[#0071BC] rounded-full"></span>
                  </div>
                  <span className="text-[11px] font-extrabold text-[#0071BC] font-montserrat uppercase tracking-wider">
                    {composer?.status === "APPROVED"
                      ? t("dashboard.verified_composer", "Compositor Verificado")
                      : t("dashboard.in_review", "En Revisión")}
                  </span>
                </div>
              </div>

              <p className="text-xs md:text-sm text-[#4C4546] font-normal max-w-xl leading-relaxed">
                {composer?.region || t("dashboard.default_region", "Compositor e Investigador Musical de Colombia")}
                {activeEmail ? ` • ${activeEmail}` : ""}
              </p>

              <div className="flex items-center gap-4 mt-2 text-xs text-[#4C4546] font-medium">
                <span className="flex items-center gap-1">
                  <span className="material-symbols-outlined text-sm text-[#0071BC]">schedule</span>
                  {t("dashboard.last_payout", "Última liquidación")}:{" "}
                  {financialSummary.lifetimeDisbursedCOP > 0
                    ? `$${financialSummary.lifetimeDisbursedCOP.toLocaleString(language === "en" ? "en-US" : "es-CO")} COP`
                    : t("dashboard.no_payouts_yet", "Sin dispersiones aún")}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1 font-bold text-[#111C2D]">
                  <span className="material-symbols-outlined text-sm text-[#FBB03B]">music_note</span>
                  {scores.length} {t("dashboard.registered_scores", "Obras Registradas")}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 w-full lg:w-auto shrink-0">
            {composer?.slug && (
              <Link
                href={`/compositores/${composer.slug}`}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 bg-[#F0F3FF] hover:bg-slate-200/60 text-[#111C2D] font-bold text-xs rounded-xl transition border border-black/5 font-montserrat"
              >
                <span className="material-symbols-outlined text-base">visibility</span>
                <span>{t("dashboard.public_profile", "Ver Perfil Público")}</span>
              </Link>
            )}
            <Link
              href="/compositor/dashboard/partituras/nueva"
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 bg-[#FBB03B] hover:bg-[#e09b2d] text-[#111C2D] font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-md hover:shadow-lg transition font-montserrat"
            >
              <span className="material-symbols-outlined text-base">upload_file</span>
              <span>{t("dashboard.upload_score_btn", "Subir Partitura")}</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 2. Navegación Principal de Pestañas */}
      <div className="bg-white p-2 rounded-2xl border border-black/5 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-2 font-montserrat">
        <button
          type="button"
          onClick={() => setActiveMainTab("metricas")}
          className={`flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl font-extrabold text-xs transition cursor-pointer ${
            activeMainTab === "metricas"
              ? "bg-[#111C2D] text-white shadow-sm"
              : "bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D] hover:bg-slate-200/60"
          }`}
        >
          <span className="material-symbols-outlined text-base text-[#FBB03B]">analytics</span>
          <span className="truncate">{t("dashboard.metrics_tab", "Métricas & Rendimiento")}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveMainTab("partituras")}
          className={`flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl font-extrabold text-xs transition cursor-pointer ${
            activeMainTab === "partituras"
              ? "bg-[#111C2D] text-white shadow-sm"
              : "bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D] hover:bg-slate-200/60"
          }`}
        >
          <span className="material-symbols-outlined text-base text-[#0071BC]">library_music</span>
          <span>{t("dashboard.scores_tab", "Catálogo de Obras")}</span>
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
              activeMainTab === "partituras"
                ? "bg-[#FBB03B] text-[#111C2D]"
                : "bg-white text-[#0071BC] border border-black/5"
            }`}
          >
            {scores.length}
          </span>
        </button>

        <Link
          href="/compositor/dashboard/perfil"
          className="flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl font-extrabold text-xs bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D] hover:bg-slate-200/60 transition"
        >
          <span className="material-symbols-outlined text-base text-[#C1272D]">badge</span>
          <span>{t("dashboard.nav_profile", "Perfil & Biografía")}</span>
        </Link>
      </div>

      {/* PESTAÑA 1: PANEL DE MÉTRICAS */}
      {activeMainTab === "metricas" && (
        <div className="space-y-8">
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="p-6 bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] flex flex-col justify-between group hover:shadow-lg transition-all">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4C4546] font-montserrat">
                  {t("dashboard.total_scores", "Partituras en Catálogo")}
                </span>
                <div className="w-10 h-10 rounded-xl bg-[#F0F3FF] flex items-center justify-center text-[#111C2D] group-hover:bg-[#111C2D] group-hover:text-white transition-colors">
                  <span className="material-symbols-outlined text-xl">library_books</span>
                </div>
              </div>
              <div className="mt-4">
                <div className="text-3xl font-black font-montserrat text-[#111C2D] tracking-tight">
                  {scores.length}
                </div>
                <div className="flex items-center gap-1 mt-2 text-[#0071BC] text-xs font-bold font-montserrat">
                  <span>{publishedScores.length} {t("dashboard.approved_scores_count", "Aprobadas")}</span>
                  <span>•</span>
                  <span>{inReviewScores.length} {t("dashboard.in_review_scores_count", "En Revisión")}</span>
                </div>
              </div>
            </div>

            <div className="p-6 bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] flex flex-col justify-between group hover:shadow-lg transition-all">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4C4546] font-montserrat">
                    {t("dashboard.royalties_balance", `Saldo de Regalías (${composerParticipationPercentage}%)`)}
                  </span>
                </div>
                <div className="w-10 h-10 rounded-xl bg-[#F0F3FF] flex items-center justify-center text-[#0071BC] group-hover:bg-[#0071BC] group-hover:text-white transition-colors">
                  <span className="material-symbols-outlined text-xl">account_balance_wallet</span>
                </div>
              </div>
              <div className="mt-4">
                <div className="text-2xl font-black font-montserrat text-[#111C2D] tracking-tight">
                  ${netRoyalties.toLocaleString(language === "en" ? "en-US" : "es-CO")} <span className="text-xs font-bold text-[#4C4546]">COP</span>
                </div>
                <div className="flex items-center gap-1 mt-2 text-[#111C2D] text-xs font-bold font-montserrat">
                  <span className="material-symbols-outlined text-base text-[#FBB03B]">verified</span>
                  <span>{t("dashboard.wompi_dispersal", "Dispersión Wompi / PSE")}</span>
                </div>
              </div>
            </div>

            <div className="p-6 bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] flex flex-col justify-between group hover:shadow-lg transition-all">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4C4546] font-montserrat">
                  {t("dashboard.scores_in_review", "En Mesa de Revisión")}
                </span>
                <div className="w-10 h-10 rounded-xl bg-[#FBB03B]/20 flex items-center justify-center text-[#111C2D]">
                  <span className="material-symbols-outlined text-xl">hourglass_top</span>
                </div>
              </div>
              <div className="mt-4">
                <div className="text-3xl font-black font-montserrat text-[#111C2D] tracking-tight">
                  {inReviewScores.length}
                </div>
                <div className="flex items-center gap-1 mt-2 text-[#4C4546] text-xs font-medium">
                  <span>{t("dashboard.in_curation", "En proceso de validación curatorial")}</span>
                </div>
              </div>
            </div>

            <div className="p-6 bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] flex flex-col justify-between group hover:shadow-lg transition-all">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4C4546] font-montserrat">
                  {t("dashboard.total_sales", "Ventas Acumuladas")}
                </span>
                <div className="w-10 h-10 rounded-xl bg-[#F0F3FF] flex items-center justify-center text-[#111C2D]">
                  <span className="material-symbols-outlined text-xl">shopping_bag</span>
                </div>
              </div>
              <div className="mt-4">
                <div className="text-3xl font-black font-montserrat text-[#111C2D] tracking-tight">
                  {totalSales}
                </div>
                <div className="flex items-center gap-1 mt-2 text-emerald-700 text-xs font-bold font-montserrat">
                  <span className="material-symbols-outlined text-base">trending_up</span>
                  <span>{t("dashboard.active_licenses", "Licencias activas")}</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* PESTAÑA 2: MIS PARTITURAS (CATÁLOGO REAL DE BASE DE DATOS) */}
      {activeMainTab === "partituras" && (
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 p-6 bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)]">
            <div className="space-y-1">
              <h2 className="text-2xl font-black font-montserrat text-[#111C2D]">
                {t("dashboard.scores_tab", "Catálogo de Obras")}
              </h2>
              <p className="text-xs text-[#4C4546]">
                {t(
                  "dashboard.scores_catalog_desc",
                  "Administra tus obras cargadas, revisa el estado de aprobación musicológica y monitorea la disponibilidad en tienda."
                )}
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => loadComposerData(false)}
                disabled={loadingScores}
                className="px-4 py-3 bg-[#F0F3FF] hover:bg-slate-200/70 text-[#111C2D] font-bold text-xs rounded-xl transition font-montserrat flex items-center justify-center gap-1.5 border border-black/5 cursor-pointer disabled:opacity-60"
                title={isEn ? "Refresh scores list" : "Actualizar lista de partituras"}
              >
                <span className={`material-symbols-outlined text-base text-[#0071BC] ${loadingScores ? "animate-spin" : ""}`}>
                  refresh
                </span>
                <span>{isEn ? "Refresh" : "Actualizar"}</span>
              </button>
              <Link
                href="/compositor/dashboard/partituras/nueva"
                className="px-5 py-3 bg-[#FBB03B] hover:bg-[#e09b2e] text-[#111C2D] font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-md transition font-montserrat flex items-center justify-center gap-2 shrink-0"
              >
                <span className="material-symbols-outlined text-lg">add_circle</span>
                {t("dashboard.upload_score_btn", "Subir Nueva Partitura")}
              </Link>
            </div>
          </div>

          {/* Toolbar de Búsqueda y Filtros */}
          <div className="p-4 bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            <div className="relative flex-1">
              <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4C4546] text-lg pointer-events-none">
                search
              </span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("dashboard.search_scores", "Buscar por título, género o clave...")}
                className="w-full pl-10 pr-10 py-2.5 text-xs bg-[#F0F3FF] border border-black/5 rounded-xl text-[#111C2D] placeholder-[#4C4546]/60 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC] transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 transition"
                  title={isEn ? "Clear search" : "Borrar búsqueda"}
                >
                  <span className="material-symbols-outlined text-base">close</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <button
                onClick={() => setScoreFilter("todas")}
                className={`px-3.5 py-2 rounded-xl text-xs font-montserrat font-bold transition whitespace-nowrap ${
                  scoreFilter === "todas"
                    ? "bg-[#111C2D] text-white shadow-2xs"
                    : "bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D]"
                }`}
              >
                {t("dashboard.filter_all", "Todas")} ({scores.length})
              </button>
              <button
                onClick={() => setScoreFilter("publicadas")}
                className={`px-3.5 py-2 rounded-xl text-xs font-montserrat font-bold transition whitespace-nowrap ${
                  scoreFilter === "publicadas"
                    ? "bg-[#111C2D] text-white shadow-2xs"
                    : "bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D]"
                }`}
              >
                {t("dashboard.filter_published", "Publicadas")} ({publishedScores.length})
              </button>
              <button
                onClick={() => setScoreFilter("revision")}
                className={`px-3.5 py-2 rounded-xl text-xs font-montserrat font-bold transition whitespace-nowrap ${
                  scoreFilter === "revision"
                    ? "bg-[#111C2D] text-white shadow-2xs"
                    : "bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D]"
                }`}
              >
                {t("dashboard.filter_in_review", "En Revisión")} ({inReviewScores.length})
              </button>
              <button
                onClick={() => setScoreFilter("rechazadas")}
                className={`px-3.5 py-2 rounded-xl text-xs font-montserrat font-bold transition whitespace-nowrap ${
                  scoreFilter === "rechazadas"
                    ? "bg-[#111C2D] text-white shadow-2xs"
                    : "bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D]"
                }`}
              >
                {t("dashboard.filter_rejected", "Con Observaciones")} ({rejectedScores.length})
              </button>
              <button
                onClick={() => setScoreFilter("despublicadas")}
                className={`px-3.5 py-2 rounded-xl text-xs font-montserrat font-bold transition whitespace-nowrap ${
                  scoreFilter === "despublicadas"
                    ? "bg-[#111C2D] text-white shadow-2xs"
                    : "bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D]"
                }`}
              >
                {isEn ? "Unpublished" : "Despublicadas"} ({archivedScores.length})
              </button>
            </div>
          </div>

          {/* Tabla de Partituras Reales */}
          <div className="bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] overflow-hidden">
            {loadingScores ? (
              <div className="p-12 text-center">
                <div className="w-8 h-8 border-3 border-[#0071BC] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                <p className="text-xs font-bold text-[#4C4546] font-montserrat">
                  {t("dashboard.loading_scores_from_db", "Cargando partituras desde la base de datos...")}
                </p>
              </div>
            ) : filteredScores.length === 0 ? (
              scores.length > 0 ? (
                /* Búsqueda o filtro activo sin resultados pero el compositor sí tiene partituras */
                <div className="p-12 sm:p-16 text-center space-y-5 animate-in fade-in duration-200">
                  <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto">
                    <span className="material-symbols-outlined text-3xl">search_off</span>
                  </div>

                  <div className="space-y-2">
                    <h3 className="font-montserrat font-black text-xl text-[#111C2D]">
                      {isEn ? "No scores match your search or filter" : "No se encontraron obras con los filtros aplicados"}
                    </h3>

                    {/* Badges de filtros activos */}
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1 pb-1">
                      {searchQuery.trim() && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0071BC]/10 text-[#0071BC] text-xs font-bold font-montserrat border border-[#0071BC]/20">
                          <span className="material-symbols-outlined text-sm">search</span>
                          <span>{isEn ? "Search:" : "Búsqueda:"} "{searchQuery.trim()}"</span>
                        </span>
                      )}
                      {scoreFilter !== "todas" && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FBB03B]/20 text-[#111C2D] text-xs font-bold font-montserrat border border-[#FBB03B]/40">
                          <span className="material-symbols-outlined text-sm">filter_alt</span>
                          <span>
                            {isEn ? "Status:" : "Estado:"}{" "}
                            {scoreFilter === "publicadas"
                              ? (isEn ? "Published" : "Publicadas")
                              : scoreFilter === "revision"
                              ? (isEn ? "In Review" : "En Revisión")
                              : scoreFilter === "despublicadas"
                              ? (isEn ? "Unpublished" : "Despublicadas")
                              : (isEn ? "With Observations" : "Con Observaciones")}
                          </span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs sm:text-sm text-[#4C4546] max-w-md mx-auto leading-relaxed">
                      {isEn
                        ? `You have ${scores.length} score${scores.length > 1 ? "s" : ""} registered in your catalog, but none match the current search or status filter. Try clearing your filters.`
                        : `Tienes ${scores.length} obra${scores.length > 1 ? "s" : ""} registrada${scores.length > 1 ? "s" : ""} en tu catálogo, pero ninguna coincide con los filtros aplicados. Prueba con otro término o limpia los filtros.`}
                    </p>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setScoreFilter("todas");
                      }}
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#0071BC] hover:bg-[#005a96] text-white font-extrabold text-xs uppercase tracking-wider font-montserrat shadow-md transition cursor-pointer active:scale-95"
                    >
                      <span className="material-symbols-outlined text-base">restart_alt</span>
                      <span>
                        {isEn
                          ? `Clear filters and show all (${scores.length})`
                          : `Limpiar filtros y ver todas (${scores.length})`}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Compositor sin ninguna partitura registrada en el sistema */
                <div className="p-12 text-center space-y-4">
                  <div className="w-16 h-16 rounded-full bg-[#F0F3FF] text-[#0071BC] flex items-center justify-center mx-auto text-3xl">
                    <span className="material-symbols-outlined">library_music</span>
                  </div>
                  <h3 className="font-montserrat font-black text-lg text-[#111C2D]">
                    {t("dashboard.no_scores_title", "Aún no tienes partituras registradas")}
                  </h3>
                  <p className="text-xs text-[#4C4546] max-w-md mx-auto leading-relaxed">
                    {t(
                      "dashboard.no_scores_desc",
                      "Sube tu primera obra en formato PDF de alta resolución con vistas previas automáticas."
                    )}
                  </p>
                  <Link
                    href="/compositor/dashboard/partituras/nueva"
                    className="inline-flex items-center gap-2 px-6 py-3 bg-[#0071BC] hover:bg-[#005a96] text-white font-bold text-xs rounded-xl shadow-md transition font-montserrat"
                  >
                    <span className="material-symbols-outlined text-base">cloud_upload</span>
                    {t("dashboard.upload_score_btn", "Subir Nueva Partitura")}
                  </Link>
                </div>
              )
            ) : (
              <div className="w-full">
                {/* Vista Móvil: Tarjetas responsivas sin scroll horizontal */}
                <div className="block md:hidden divide-y divide-black/5">
                  {filteredScores.map((score) => (
                    <div key={score.id} className="p-4 sm:p-5 space-y-3 hover:bg-[#F0F3FF]/40 transition">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-xl bg-[#111C2D] text-[#FBB03B] flex items-center justify-center shrink-0 font-bold mt-0.5">
                            <span className="material-symbols-outlined text-lg">music_note</span>
                          </div>
                          <div>
                            <h3 className="font-bold font-montserrat text-sm text-[#111C2D] leading-snug">
                              {score.title}
                            </h3>
                            <span className="text-[11px] text-[#4C4546] block">
                              {score.pages_count ? `${score.pages_count} ${t("dashboard.pages", "páginas")}` : "PDF Digital"}
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {score.status === "APPROVED" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full text-[10px] font-extrabold font-montserrat border border-emerald-200">
                              <span className="material-symbols-outlined text-xs">verified</span>
                              {t("dashboard.approved_in_store", "Aprobada")}
                            </span>
                          )}
                          {score.status === "IN_REVIEW" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-800 rounded-full text-[10px] font-extrabold font-montserrat border border-amber-200">
                              <span className="material-symbols-outlined text-xs">hourglass_top</span>
                              {t("dashboard.filter_in_review", "En Revisión")}
                            </span>
                          )}
                          {score.status === "REJECTED" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-50 text-rose-800 rounded-full text-[10px] font-extrabold font-montserrat border border-rose-200">
                              <span className="material-symbols-outlined text-xs">edit_note</span>
                              {t("dashboard.filter_rejected", "Corregir")}
                            </span>
                          )}
                          {score.status === "ARCHIVED" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 text-slate-700 rounded-full text-[10px] font-extrabold font-montserrat border border-slate-300">
                              <span className="material-symbols-outlined text-xs">inventory_2</span>
                              {isEn ? "Unpublished" : "Despublicada"}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1 border-t border-black/5">
                        <div>
                          <span className="font-bold text-[#111C2D]">{score.genre || "Piano Solo"}</span>
                          <span className="inline-block ml-2 px-2 py-0.5 bg-[#F0F3FF] text-[#0071BC] text-[10px] font-bold rounded font-montserrat">
                            {score.difficulty || "Intermedio"}
                          </span>
                        </div>
                        <div className="font-mono font-bold text-xs text-[#111C2D] text-right">
                          {Number(score.price_cop ?? 45000) === 0
                            ? (isEn ? "Free ($0 COP)" : "Gratis ($0 COP)")
                            : `$${Number(score.price_cop ?? 45000).toLocaleString(language === "en" ? "en-US" : "es-CO")} COP`}
                        </div>
                      </div>

                      <div className="pt-2">
                        {score.status === "REJECTED" && (
                          <button
                            onClick={() => openEditModal(score)}
                            className="w-full py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center justify-center gap-1 shadow-sm cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-sm">edit_note</span>
                            {t("dashboard.correct_score_btn", "Ver Observaciones & Corregir")}
                          </button>
                        )}

                        {score.status === "IN_REVIEW" && (
                          <button
                            onClick={() => openEditModal(score)}
                            className="w-full py-2 bg-[#F0F3FF] hover:bg-slate-200/80 text-[#111C2D] rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center justify-center gap-1 border border-black/5 cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-sm">edit</span>
                            {t("dashboard.edit_score_btn", "Editar")}
                          </button>
                        )}

                        {score.status === "ARCHIVED" && (
                          <button
                            onClick={() => openEditModal(score)}
                            className="w-full py-2 bg-[#F0F3FF] hover:bg-slate-200 text-[#111C2D] rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center justify-center gap-1 border border-black/5 cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-sm">edit</span>
                            {isEn ? "Edit & Resubmit" : "Editar & Reenviar a Revisión"}
                          </button>
                        )}

                        {score.status === "APPROVED" && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {score.slug && (
                              <Link
                                href={`/partitura/${score.slug}`}
                                className="py-2 bg-[#F0F3FF] hover:bg-slate-200/60 text-[#0071BC] rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center justify-center gap-1 border border-black/5"
                              >
                                <span className="material-symbols-outlined text-sm">visibility</span>
                                {t("dashboard.view_in_store", "Ver en Tienda")}
                              </Link>
                            )}
                            <button
                              onClick={() => openEditModal(score)}
                              className="py-2 bg-slate-100 hover:bg-slate-200 text-[#111C2D] rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center justify-center gap-1 border border-black/5 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-sm">edit</span>
                              {t("dashboard.edit_score_btn", "Editar")}
                            </button>
                            <button
                              onClick={() => {
                                setUnpublishingScore(score);
                                setUnpublishReason("");
                              }}
                              className="py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center justify-center gap-1 border border-amber-200 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-sm">archive</span>
                              {isEn ? "Unpublish" : "Despublicar"}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Vista Escritorio: Tabla completa */}
                <div className="hidden md:block w-full overflow-x-auto overscroll-x-contain">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F0F3FF] text-[#4C4546] font-montserrat text-[11px] font-extrabold uppercase tracking-wider border-b border-black/5">
                        <th className="py-4 px-6">{t("dashboard.table_title", "Título de la Obra")}</th>
                        <th className="py-4 px-6">{t("dashboard.table_genre", "Género")} / {t("dashboard.table_difficulty", "Dificultad")}</th>
                        <th className="py-4 px-6">{t("dashboard.table_price", "Precio")}</th>
                        <th className="py-4 px-6">{t("dashboard.table_status", "Estado")}</th>
                        <th className="py-4 px-6 text-right">{t("dashboard.table_actions", "Acciones")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/5 text-xs text-[#111C2D]">
                      {filteredScores.map((score) => (
                        <tr key={score.id} className="hover:bg-[#F0F3FF]/40 transition group">
                          <td className="py-4 px-6">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-xl bg-[#111C2D] text-[#FBB03B] flex items-center justify-center shrink-0 font-bold">
                                <span className="material-symbols-outlined text-xl">music_note</span>
                              </div>
                              <div>
                                <h3 className="font-bold font-montserrat text-sm text-[#111C2D] group-hover:text-[#0071BC] transition-colors">
                                  {score.title}
                                </h3>
                                <span className="text-[11px] text-[#4C4546] block">
                                  {score.pages_count ? `${score.pages_count} ${t("dashboard.pages", "páginas")}` : "PDF Digital"}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="py-4 px-6">
                            <span className="font-bold text-[#111C2D] block">{score.genre || "Piano Solo"}</span>
                            <span className="inline-block px-2 py-0.5 bg-[#F0F3FF] text-[#0071BC] text-[10px] font-bold rounded mt-0.5 font-montserrat">
                              {score.difficulty || "Intermedio"}
                            </span>
                          </td>

                          <td className="py-4 px-6 font-mono font-bold">
                            <div>
                              {Number(score.price_cop ?? 45000) === 0
                                ? (isEn ? "Free ($0 COP)" : "Gratis ($0 COP)")
                                : `$${Number(score.price_cop ?? 45000).toLocaleString(language === "en" ? "en-US" : "es-CO")} COP`}
                            </div>
                            {score.price_usd && (
                              <span className="text-[10px] text-[#4C4546]">(${score.price_usd} USD)</span>
                            )}
                          </td>

                          <td className="py-4 px-6">
                            {score.status === "APPROVED" && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-full text-[10px] font-extrabold font-montserrat border border-emerald-200">
                                <span className="material-symbols-outlined text-xs">verified</span>
                                {t("dashboard.approved_in_store", "Aprobada & En Tienda")}
                              </span>
                            )}
                            {score.status === "IN_REVIEW" && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 text-amber-800 rounded-full text-[10px] font-extrabold font-montserrat border border-amber-200">
                                <span className="material-symbols-outlined text-xs">hourglass_top</span>
                                {t("dashboard.filter_in_review", "En Revisión")}
                              </span>
                            )}
                            {score.status === "REJECTED" && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-50 text-rose-800 rounded-full text-[10px] font-extrabold font-montserrat border border-rose-200">
                                <span className="material-symbols-outlined text-xs">edit_note</span>
                                {t("dashboard.filter_rejected", "Requiere Corrección")}
                              </span>
                            )}
                            {score.status === "ARCHIVED" && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full text-[10px] font-extrabold font-montserrat border border-slate-300">
                                <span className="material-symbols-outlined text-xs">inventory_2</span>
                                {isEn ? "Despublicada" : "Despublicada / Retirada"}
                              </span>
                            )}
                          </td>

                          <td className="py-4 px-6 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {score.status === "REJECTED" && (
                                <button
                                  onClick={() => openEditModal(score)}
                                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center gap-1 shadow-sm cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-sm">edit_note</span>
                                  {t("dashboard.correct_score_btn", "Ver Observaciones & Corregir")}
                                </button>
                              )}

                              {score.status === "IN_REVIEW" && (
                                <button
                                  onClick={() => openEditModal(score)}
                                  className="px-3 py-1.5 bg-[#F0F3FF] hover:bg-slate-200/80 text-[#111C2D] rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center gap-1 border border-black/5 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-sm">edit</span>
                                  {t("dashboard.edit_score_btn", "Editar")}
                                </button>
                              )}

                              {score.status === "ARCHIVED" && (
                                <button
                                  onClick={() => openEditModal(score)}
                                  className="px-3 py-1.5 bg-[#F0F3FF] hover:bg-slate-200 text-[#111C2D] rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center gap-1 border border-black/5 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-sm">edit</span>
                                  {isEn ? "Editar & Reenviar" : "Editar & Reenviar"}
                                </button>
                              )}

                              {score.status === "APPROVED" && (
                                <>
                                  {score.slug && (
                                    <Link
                                      href={`/partitura/${score.slug}`}
                                      className="px-3 py-1.5 bg-[#F0F3FF] hover:bg-slate-200/60 text-[#0071BC] rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center gap-1 border border-black/5"
                                    >
                                      <span className="material-symbols-outlined text-sm">visibility</span>
                                      {t("dashboard.view_in_store", "Ver en Tienda")}
                                    </Link>
                                  )}
                                  <button
                                    onClick={() => openEditModal(score)}
                                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-[#111C2D] rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center gap-1 border border-black/5 cursor-pointer"
                                    title={isEn ? "Edit score (will enter review)" : "Editar partitura (entrará a revisión técnica)"}
                                  >
                                    <span className="material-symbols-outlined text-sm">edit</span>
                                    {t("dashboard.edit_score_btn", "Editar")}
                                  </button>
                                  <button
                                    onClick={() => {
                                      setUnpublishingScore(score);
                                      setUnpublishReason("");
                                    }}
                                    className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl font-bold text-xs transition font-montserrat inline-flex items-center gap-1 border border-amber-200 cursor-pointer"
                                    title={isEn ? "Unpublish from store" : "Retirar de la tienda"}
                                  >
                                    <span className="material-symbols-outlined text-sm">archive</span>
                                    {isEn ? "Unpublish" : "Despublicar"}
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL DE EDICIÓN Y SUBSANACIÓN DE PARTITURAS */}
      {editingScore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl space-y-6 my-8 border border-black/10 text-[#111C2D]">
            <div className="flex items-center justify-between border-b border-black/5 pb-4">
              <div>
                <h3 className="text-xl font-black font-montserrat text-[#111C2D]">
                  {editingScore.status === "REJECTED" ? "Corregir & Reenviar Partitura" : "Editar Partitura"}
                </h3>
                <p className="text-xs text-[#4C4546]">
                  Obra: <span className="font-bold">{editingScore.title}</span>
                </p>
              </div>
              <button
                onClick={() => setEditingScore(null)}
                className="p-1 rounded-lg text-[#4C4546] hover:bg-slate-100 transition"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* BANNER DE NOTAS DE RECHAZO SI APLICA */}
            {editingScore.status === "REJECTED" && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-1 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-rose-800 font-montserrat">
                  <span className="material-symbols-outlined text-base">warning</span>
                  <span>Observaciones del Equipo de Curaduría:</span>
                </div>
                <p className="text-rose-900 leading-relaxed font-medium pl-5">
                  {editingScore.rejection_notes || "Por favor revisa el archivo PDF cargado o la información técnica suministrada para cumplir los estándares editoriales."}
                </p>
              </div>
            )}

            {/* BANNER DE ADVERTENCIA PARA OBRAS PUBLICADAS */}
            {editingScore.status === "APPROVED" && (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-1 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-amber-900 font-montserrat">
                  <span className="material-symbols-outlined text-base text-amber-700">warning</span>
                  <span>{isEn ? "Notice: Score will enter moderation review" : "Aviso de moderación al editar una obra publicada"}</span>
                </div>
                <p className="text-amber-950 leading-relaxed font-medium pl-5">
                  {isEn
                    ? "This score is currently published in the store. If you save changes, it will be temporarily unpublished from the public store and will return to the editorial curation queue (In Review) until an administrator reviews and approves the updates."
                    : "Esta obra está actualmente aprobada y publicada en la tienda. Si realizas cambios y guardas, la partitura saldrá temporalmente de la tienda pública y volverá a la bandeja de revisión técnica de los moderadores (estado \"En Revisión\") hasta que sea aprobada nuevamente."}
                </p>
              </div>
            )}

            {/* BANNER PARA OBRAS DESPUBLICADAS */}
            {editingScore.status === "ARCHIVED" && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-slate-800 font-montserrat">
                  <span className="material-symbols-outlined text-base text-slate-600">inventory_2</span>
                  <span>{isEn ? "Score is currently unpublished" : "Obra actualmente despublicada / retirada"}</span>
                </div>
                <div className="text-slate-700 leading-relaxed font-medium pl-5 space-y-1">
                  {editingScore.unpublish_reason && (
                    <p className="italic text-slate-600">
                      <strong>{isEn ? "Registered reason:" : "Motivo registrado:"}</strong> "{editingScore.unpublish_reason}"
                    </p>
                  )}
                  <p>
                    {isEn
                      ? "Editing and saving will send this score to the moderation team for review and reactivation in the store."
                      : "Al editar y guardar, la obra será enviada a la bandeja de revisión técnica de los moderadores para su evaluación y posterior reactivación en la tienda."}
                  </p>
                </div>
              </div>
            )}

            {editError && (
              <div className="p-3 bg-rose-50 text-rose-700 text-xs font-bold rounded-xl border border-rose-200 font-montserrat">
                ⚠️ {editError}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                  Título de la Obra *
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/5 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Género / Estilo *
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/5 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  >
                    <option value="Pasillo">Pasillo</option>
                    <option value="Bambuco">Bambuco</option>
                    <option value="Cumbia">Cumbia</option>
                    <option value="Guabina">Guabina</option>
                    <option value="Joropo">Joropo</option>
                    <option value="Vallenato">Vallenato</option>
                    <option value="Porro">Porro</option>
                    <option value="Currulao">Currulao</option>
                    <option value="Danza">Danza</option>
                    <option value="Vals">Vals</option>
                    <option value="Sinfónico / Clásico">Sinfónico / Clásico</option>
                    <option value="Otro">Otro Ritmo</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Dificultad *
                  </label>
                  <select
                    value={editDifficulty}
                    onChange={(e) => setEditDifficulty(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/5 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  >
                    <option value="Principiante">Principiante (Nivel 1 - 3)</option>
                    <option value="Intermedio">Intermedio (Nivel 4 - 6)</option>
                    <option value="Avanzado">Avanzado (Nivel 7 - 9)</option>
                    <option value="Virtuoso">Virtuoso (Nivel 10+)</option>
                  </select>
                </div>
              </div>

              {/* Precios COP y USD con TRM Dinámica (admite $0 para dominio público) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Precio en Pesos Colombianos (COP) *
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-[#4C4546]">$</span>
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      step="any"
                      required
                      value={editPriceCOP}
                      onChange={(e) => {
                        const val = Math.max(0, parseFloat(e.target.value) || 0);
                        setEditPriceCOP(val);
                        setEditPriceUSD(val === 0 ? 0 : convertCopToUsd(val, usdRate));
                      }}
                      className="w-full pl-7 pr-12 py-2.5 bg-[#F0F3FF] border border-black/5 rounded-xl font-bold font-mono text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-[10px] text-[#4C4546]">COP</span>
                  </div>
                  <span className="text-[10px] text-[#4C4546] mt-1 block">
                    Ingresa 0 si es una obra gratuita / de dominio público.
                  </span>
                </div>

                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Precio en Dólares (USD)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-[#4C4546]">$</span>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      step="any"
                      required
                      value={editPriceUSD}
                      onChange={(e) => {
                        const val = Math.max(0, parseFloat(e.target.value) || 0);
                        setEditPriceUSD(val);
                        setEditPriceCOP(val === 0 ? 0 : convertUsdToCop(val, usdRate));
                      }}
                      className="w-full pl-7 pr-12 py-2.5 bg-[#F0F3FF] border border-black/5 rounded-xl font-bold font-mono text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-[10px] text-[#4C4546]">USD</span>
                  </div>
                </div>
              </div>

              {/* Instrumentación y Muestra de Audio */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Instrumentación
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Piano solo, piano y violín..."
                    value={editInstrumentation}
                    onChange={(e) => setEditInstrumentation(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/5 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                    Enlace de Audio / Video (Spotify/YouTube/SoundCloud)
                  </label>
                  <input
                    type="url"
                    placeholder="https://..."
                    value={editAudioLink}
                    onChange={(e) => setEditAudioLink(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/5 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                  />
                </div>
              </div>

              {/* Descripción */}
              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                  Descripción / Notas de la Obra
                </label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="Detalles sobre el arreglo, contexto histórico, indicación de tempo..."
                  className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/5 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                />
              </div>

              {/* Cargar o Reemplazar PDF Maestro */}
              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                  Reemplazar Archivo PDF Maestro (Opcional si solo corriges metadatos)
                </label>
                <div
                  onClick={() => editFileInputRef.current?.click()}
                  className="p-4 bg-[#F0F3FF] border-2 border-dashed border-[#0071BC]/30 hover:border-[#0071BC] rounded-xl text-center cursor-pointer transition"
                >
                  <input
                    ref={editFileInputRef}
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) handleEditPdfSelected(e.target.files[0]);
                    }}
                  />
                  <div className="flex items-center justify-center gap-2 text-[#0071BC] font-bold font-montserrat">
                    <span className="material-symbols-outlined">upload_file</span>
                    <span>{editPdfFile ? editPdfFile.name : "Seleccionar nuevo PDF en tu equipo"}</span>
                  </div>
                  {isProcessingEditPdf && (
                    <p className="text-[10px] text-amber-700 font-bold mt-1 animate-pulse">
                      ⏳ Procesando PDF y generando muestras difuminadas...
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-black/5">
                <button
                  type="button"
                  onClick={() => setEditingScore(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-[#111C2D] font-bold rounded-xl transition font-montserrat"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit || isProcessingEditPdf}
                  className="px-5 py-2 bg-[#0071BC] hover:bg-[#005a96] disabled:opacity-50 text-white font-bold rounded-xl transition font-montserrat flex items-center gap-2"
                >
                  {isSavingEdit ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Guardando y Subiendo a Cloudflare...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-sm">send</span>
                      <span>Guardar & Reenviar a Revisión</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE DESPUBLICACIÓN / RETIRO DE OBRA */}
      {unpublishingScore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 sm:p-8 shadow-2xl space-y-6 my-8 border border-black/10 text-[#111C2D]">
            <div className="flex items-center justify-between border-b border-black/5 pb-4">
              <div>
                <h3 className="text-xl font-black font-montserrat text-[#111C2D] flex items-center gap-2">
                  <span className="material-symbols-outlined text-amber-600">archive</span>
                  <span>{isEn ? "Unpublish Score from Store" : "Retirar Obra de la Tienda"}</span>
                </h3>
                <p className="text-xs text-[#4C4546]">
                  {isEn ? "Score:" : "Obra:"} <span className="font-bold">{unpublishingScore.title}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnpublishingScore(null)}
                className="p-1 rounded-lg text-[#4C4546] hover:bg-slate-100 transition"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="p-4 bg-amber-50/80 border border-amber-200/90 rounded-xl space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-amber-900 font-montserrat">
                <span className="material-symbols-outlined text-base">info</span>
                <span>{isEn ? "What happens when unpublishing?" : "¿Qué sucede al retirar la obra de la tienda?"}</span>
              </div>
              <ul className="text-amber-950 space-y-1.5 leading-relaxed pl-5 list-disc font-medium">
                <li>
                  {isEn
                    ? "The piece is immediately unmounted from the public catalog and store; no new buyers can purchase it."
                    : "La partitura se desmonta de inmediato del catálogo público y de la tienda; ningún nuevo usuario podrá comprarla."}
                </li>
                <li>
                  {isEn
                    ? "Existing buyers retain their legal lifetime right to access and download their purchased watermarked score."
                    : "Los compradores que ya hayan adquirido la partitura conservan su derecho legítimo a descargar su licencia en su biblioteca."}
                </li>
                <li>
                  {isEn
                    ? "If the score has 0 sales, it is cleanly removed from the store with no pending licensing commitments."
                    : "Si la partitura nunca se ha vendido (0 ventas), se retira limpiamente sin ningún compromiso pendiente."}
                </li>
              </ul>
            </div>

            <form onSubmit={handleConfirmUnpublish} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                  {isEn ? "Reason for unpublishing *" : "Motivo de despublicación / retiro *"}
                </label>
                <textarea
                  required
                  rows={3}
                  value={unpublishReason}
                  onChange={(e) => setUnpublishReason(e.target.value)}
                  placeholder={
                    isEn
                      ? "e.g., Copyright updates, new edition in progress, personal decision..."
                      : "ej. Actualización de derechos de autor, preparación de nueva edición digital, decisión personal..."
                  }
                  className="w-full px-4 py-2.5 rounded-xl border border-black/10 focus:border-[#0071BC] focus:ring-1 focus:ring-[#0071BC] outline-none transition resize-none text-xs"
                />
                <p className="text-[11px] text-[#64748b] mt-1">
                  {isEn
                    ? "This reason will be recorded in the system, notified to the editorial team, and confirmed to your email."
                    : "Este motivo quedará registrado en la plataforma, será notificado a la administración editorial y se te enviará confirmación a tu correo."}
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-black/5">
                <button
                  type="button"
                  disabled={isUnpublishing}
                  onClick={() => setUnpublishingScore(null)}
                  className="px-5 py-2.5 rounded-xl border border-black/10 font-bold hover:bg-slate-50 transition font-montserrat cursor-pointer disabled:opacity-50"
                >
                  {isEn ? "Cancel" : "Cancelar"}
                </button>
                <button
                  type="submit"
                  disabled={isUnpublishing || !unpublishReason.trim()}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold transition font-montserrat flex items-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                >
                  {isUnpublishing ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>{isEn ? "Processing..." : "Retirando..."}</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-sm">archive</span>
                      <span>{isEn ? "Confirm Unpublish" : "Confirmar Retiro de Tienda"}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CompositorDashboardPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center p-12 text-center text-xs font-bold text-slate-500 font-montserrat">
        Cargando tablero...
      </div>
    }>
      <CompositorDashboardContent />
    </Suspense>
  );
}
