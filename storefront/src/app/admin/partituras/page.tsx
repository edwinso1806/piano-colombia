"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  getAdminScoresQueue,
  approveScoreAdmin,
  rejectScoreAdmin,
  unpublishScoreAdmin,
  updateScoreEditorialAdmin,
} from "@/lib/api-client";

interface ScoreItem {
  id: string;
  title: string;
  slug: string;
  genre: string;
  difficulty: string;
  price_cop: number;
  price_usd: number;
  pages_count: number;
  instrumentation?: string;
  tonality?: string;
  description_es?: string;
  description_en?: string;
  status: "IN_REVIEW" | "APPROVED" | "REJECTED" | "ARCHIVED";
  rejection_notes?: string;
  unpublish_reason?: string;
  unpublished_at?: string;
  unpublished_by?: string;
  preview_images?: string[];
  original_pdf_url?: string;
  preview_pdf_url?: string;
  audio_sample_url?: string;
  createdAt: string;
  composer?: {
    id: string;
    artistic_name?: string;
    full_name?: string;
    email?: string;
  };
}

const getPdfUrl = (url?: string) => {
  if (!url) return "#";
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) return url;
  const backendUrl = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000";

  // Si no incluye el endpoint /media?key=, convertirlo a la URL de transmisión
  if (!url.includes("/media?key=")) {
    const cleanKey = url.replace(/^\//, "");
    return `${backendUrl}/media?key=${encodeURIComponent(cleanKey)}`;
  }

  return `${backendUrl}${url.startsWith("/") ? "" : "/"}${url}`;
};

type AdminAudioEmbed =
  | { type: "youtube"; embedUrl: string; rawUrl: string }
  | { type: "spotify"; embedUrl: string; rawUrl: string }
  | { type: "soundcloud"; embedUrl: string; rawUrl: string }
  | { type: "audio"; srcUrl: string; rawUrl: string }
  | { type: "external"; rawUrl: string };

function parseAdminAudioEmbed(raw?: string | null): AdminAudioEmbed | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // YouTube
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  if (ytMatch && ytMatch[1]) {
    return {
      type: "youtube",
      embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}`,
      rawUrl: trimmed,
    };
  }

  // Spotify
  const spMatch = trimmed.match(
    /open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist|episode)\/([a-zA-Z0-9]+)/
  );
  if (spMatch && spMatch[1] && spMatch[2]) {
    return {
      type: "spotify",
      embedUrl: `https://open.spotify.com/embed/${spMatch[1]}/${spMatch[2]}?utm_source=generator`,
      rawUrl: trimmed,
    };
  }

  // SoundCloud
  if (trimmed.includes("soundcloud.com/")) {
    return {
      type: "soundcloud",
      embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(trimmed)}&color=%230071BC&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false`,
      rawUrl: trimmed,
    };
  }

  // Direct audio file or backend media proxy
  if (
    /\.(mp3|wav|ogg|m4a|aac|flac)(\?.*)?$/i.test(trimmed) ||
    trimmed.includes("/media?key=") ||
    trimmed.includes("/store/media?key=")
  ) {
    return {
      type: "audio",
      srcUrl: getPdfUrl(trimmed),
      rawUrl: getPdfUrl(trimmed),
    };
  }

  return {
    type: "external",
    rawUrl: trimmed.startsWith("http") ? trimmed : getPdfUrl(trimmed),
  };
}

export default function AdminPartiturasPage() {
  const [scores, setScores] = useState<ScoreItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"ALL" | "IN_REVIEW" | "APPROVED" | "REJECTED" | "ARCHIVED">("ALL");

  // Rejection Modal State
  const [selectedScoreForReject, setSelectedScoreForReject] = useState<ScoreItem | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  // Unpublish Modal State
  const [selectedScoreForUnpublish, setSelectedScoreForUnpublish] = useState<ScoreItem | null>(null);
  const [unpublishReason, setUnpublishReason] = useState("");

  // Editorial Text Correction Modal State (sin alterar el estado de moderación)
  const [editingScoreText, setEditingScoreText] = useState<ScoreItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editInstrumentation, setEditInstrumentation] = useState("");
  const [editDescEs, setEditDescEs] = useState("");
  const [editDescEn, setEditDescEn] = useState("");
  const [editAutoTranslateEn, setEditAutoTranslateEn] = useState(true);
  const [savingEditorial, setSavingEditorial] = useState(false);

  // Inspection Modal State (Full Score Viewer)
  const [inspectingScore, setInspectingScore] = useState<ScoreItem | null>(null);

  // Notification Banner
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const fetchScores = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await getAdminScoresQueue();
      if (data && Array.isArray(data)) {
        setScores(data);
      }
    } catch (err: any) {
      console.warn("Error cargando partituras:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchScores(false);
  }, []);

  const handleApprove = async (score: ScoreItem) => {
    setActionLoading(true);
    setFeedback(null);
    try {
      const res = await approveScoreAdmin(score.id);
      // Actualización inmediata en el estado local sin necesidad de recargar la página
      setScores((prev) =>
        prev.map((item) =>
          item.id === score.id
            ? {
                ...item,
                status: "APPROVED",
                rejection_notes: undefined,
                unpublish_reason: undefined,
                unpublished_at: undefined,
                unpublished_by: undefined,
              }
            : item
        )
      );
      setFeedback({
        type: "success",
        message: res?.recipient
          ? `✅ Partitura "${score.title}" aprobada y publicada en la tienda. Correo de confirmación enviado a ${res.recipient}.`
          : `✅ Partitura "${score.title}" aprobada y publicada en la tienda. Correo de notificación enviado al compositor.`,
      });
      fetchScores(true);
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err.message || "Error al aprobar la partitura.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedScoreForReject) return;
    if (!rejectionReason.trim()) {
      setFeedback({
        type: "error",
        message: "Debes ingresar las observaciones o motivos para el rechazo.",
      });
      return;
    }

    setActionLoading(true);
    setFeedback(null);
    try {
      const reasonClean = rejectionReason.trim();
      const targetId = selectedScoreForReject.id;
      const targetTitle = selectedScoreForReject.title;
      const res = await rejectScoreAdmin(targetId, reasonClean);
      setScores((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? { ...item, status: "REJECTED", rejection_notes: reasonClean }
            : item
        )
      );
      setFeedback({
        type: "success",
        message: res?.recipient
          ? `⚠️ Partitura "${targetTitle}" rechazada. Se enviaron las observaciones por correo electrónico a ${res.recipient} para su subsanación.`
          : `⚠️ Partitura "${targetTitle}" rechazada. Se enviaron las observaciones por correo al autor para su subsanación.`,
      });
      setSelectedScoreForReject(null);
      setRejectionReason("");
      fetchScores(true);
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err.message || "Error al rechazar la partitura.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmUnpublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedScoreForUnpublish) return;
    if (!unpublishReason.trim()) {
      setFeedback({
        type: "error",
        message: "Debes ingresar el motivo para despublicar la partitura.",
      });
      return;
    }

    setActionLoading(true);
    setFeedback(null);
    try {
      const reasonClean = unpublishReason.trim();
      const targetId = selectedScoreForUnpublish.id;
      const targetTitle = selectedScoreForUnpublish.title;
      const res = await unpublishScoreAdmin(targetId, reasonClean);
      setScores((prev) =>
        prev.map((item) =>
          item.id === targetId
            ? {
                ...item,
                status: "ARCHIVED",
                unpublish_reason: reasonClean,
                unpublished_by: "admin",
                unpublished_at: new Date().toISOString(),
              }
            : item
        )
      );
      setFeedback({
        type: "success",
        message: res?.recipient
          ? `📦 Partitura "${targetTitle}" retirada de la tienda. Se notificó al autor (${res.recipient}) con el motivo indicado.`
          : `📦 Partitura "${targetTitle}" retirada de la tienda con éxito.`,
      });
      setSelectedScoreForUnpublish(null);
      setUnpublishReason("");
      fetchScores(true);
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err.message || "Error al retirar la partitura de la tienda.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const openScoreEditorialModal = (s: ScoreItem) => {
    setEditingScoreText(s);
    setEditTitle(s.title || "");
    setEditInstrumentation(s.instrumentation || "");
    setEditDescEs(s.description_es || "");
    setEditDescEn(s.description_en || "");
    setEditAutoTranslateEn(!s.description_en && !!s.description_es);
  };

  const handleSaveScoreEditorial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingScoreText) return;
    if (!editTitle.trim()) {
      setFeedback({
        type: "error",
        message: "El título de la partitura no puede quedar vacío.",
      });
      return;
    }

    setSavingEditorial(true);
    setFeedback(null);
    try {
      await updateScoreEditorialAdmin(editingScoreText.id, {
        title: editTitle.trim(),
        instrumentation: editInstrumentation.trim(),
        description_es: editDescEs,
        description_en: editDescEn,
        auto_translate_en: editAutoTranslateEn,
      });
      setFeedback({
        type: "success",
        message: `✏️ Correcciones editoriales guardadas para "${editTitle.trim()}" sin alterar su estado actual.`,
      });
      setEditingScoreText(null);
      await fetchScores();
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err.message || "Error al guardar las correcciones editoriales.",
      });
    } finally {
      setSavingEditorial(false);
    }
  };

  const filteredScores = scores.filter((s) => {
    if (activeTab === "ALL") return true;
    return s.status === activeTab;
  });

  const countInReview = scores.filter((s) => s.status === "IN_REVIEW").length;
  const countApproved = scores.filter((s) => s.status === "APPROVED").length;
  const countRejected = scores.filter((s) => s.status === "REJECTED").length;
  const countArchived = scores.filter((s) => s.status === "ARCHIVED").length;

  return (
    <div className="space-y-8 text-[#111C2D]">
      {/* Header del Módulo */}
      <div>
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F0F3FF] border border-[#0071BC]/10 text-[#0071BC] text-[11px] font-extrabold uppercase tracking-wider mb-2 font-montserrat">
          <span className="material-symbols-outlined text-xs">library_music</span>
          Inspección Musicológica & Curaduría Editorial
        </div>
        <h1 className="text-2xl sm:text-3xl font-black font-montserrat text-[#111C2D] tracking-tight">
          Moderación de Partituras
        </h1>
        <p className="text-xs md:text-sm text-[#4C4546] font-medium max-w-2xl leading-relaxed">
          Inspecciona los archivos maestros PDF, revisa las muestras generadas con marcas de agua y difuminado, y aprueba o rechaza con observaciones técnicas.
        </p>
      </div>

      {/* Banner de Feedback */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl flex items-center justify-between text-xs font-medium ${
            feedback.type === "success"
              ? "bg-emerald-50 border border-emerald-200 text-emerald-900"
              : "bg-rose-50 border border-rose-200 text-rose-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-base shrink-0">
              {feedback.type === "success" ? "check_circle" : "error"}
            </span>
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-700"
          >
            <span className="material-symbols-outlined text-sm">close</span>
          </button>
        </div>
      )}

      {/* Tabs de Filtro de Estado */}
      <div className="flex flex-wrap items-center gap-2 border-b border-black/5 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("ALL")}
          className={`px-4 py-2 rounded-xl text-xs font-bold font-montserrat transition cursor-pointer ${
            activeTab === "ALL"
              ? "bg-[#111C2D] text-white shadow-xs"
              : "bg-[#F0F3FF] text-[#4C4546] hover:text-[#111C2D]"
          }`}
        >
          Todas las Partituras ({scores.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("IN_REVIEW")}
          className={`px-4 py-2 rounded-xl text-xs font-bold font-montserrat transition flex items-center gap-1.5 cursor-pointer ${
            activeTab === "IN_REVIEW"
              ? "bg-[#FBB03B] text-[#111C2D] shadow-xs"
              : "bg-amber-50 text-amber-800 hover:bg-amber-100"
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
          <span>En Revisión / Pendientes ({countInReview})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("APPROVED")}
          className={`px-4 py-2 rounded-xl text-xs font-bold font-montserrat transition flex items-center gap-1.5 cursor-pointer ${
            activeTab === "APPROVED"
              ? "bg-emerald-600 text-white shadow-xs"
              : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
          }`}
        >
          <span>Aprobadas ({countApproved})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("REJECTED")}
          className={`px-4 py-2 rounded-xl text-xs font-bold font-montserrat transition flex items-center gap-1.5 cursor-pointer ${
            activeTab === "REJECTED"
              ? "bg-[#C1272D] text-white shadow-xs"
              : "bg-rose-50 text-[#C1272D] hover:bg-rose-100"
          }`}
        >
          <span>Rechazadas ({countRejected})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("ARCHIVED")}
          className={`px-4 py-2 rounded-xl text-xs font-bold font-montserrat transition flex items-center gap-1.5 cursor-pointer ${
            activeTab === "ARCHIVED"
              ? "bg-slate-700 text-white shadow-xs"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
          }`}
        >
          <span className="material-symbols-outlined text-xs">inventory_2</span>
          <span>Despublicadas ({countArchived})</span>
        </button>
      </div>

      {/* Lista de Partituras */}
      {loading ? (
        <div className="p-12 text-center text-xs text-slate-500 font-medium">
          <div className="w-8 h-8 border-2 border-[#0071BC] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          Cargando cola de partituras de la base de datos...
        </div>
      ) : filteredScores.length === 0 ? (
        scores.length > 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-black/5 shadow-xs space-y-4 max-w-lg mx-auto animate-in fade-in duration-200">
            <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-3xl">filter_alt_off</span>
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#111C2D] font-montserrat">No hay partituras con el estado seleccionado</h3>
              <p className="text-xs text-[#4C4546] max-w-sm mx-auto leading-relaxed">
                Hay {scores.length} obras registradas en total en la plataforma, pero ninguna se encuentra actualmente con el filtro {activeTab === "IN_REVIEW" ? "«Pendientes de Revisión»" : activeTab === "APPROVED" ? "«Aprobadas / En Catálogo»" : activeTab === "REJECTED" ? "«Rechazadas con Observaciones»" : ""}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("ALL")}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0071BC] hover:bg-[#005a96] text-white text-xs font-bold font-montserrat transition cursor-pointer shadow-2xs active:scale-95"
            >
              <span className="material-symbols-outlined text-sm">restart_alt</span>
              <span>Ver todas las partituras ({scores.length})</span>
            </button>
          </div>
        ) : (
          <div className="bg-white rounded-2xl p-12 text-center border border-black/5 shadow-2xs space-y-3">
            <span className="material-symbols-outlined text-4xl text-slate-300">library_music</span>
            <h3 className="text-sm font-bold text-slate-700 font-montserrat">No hay partituras registradas</h3>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              Cuando los compositores registren obras, aparecerán aquí para su inspección técnica.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-6">
          {filteredScores.map((s) => {
            const composerName =
              s.composer?.artistic_name || s.composer?.full_name || "Compositor PC";

            return (
              <div
                key={s.id}
                className="bg-white rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] p-6 md:p-8 space-y-6"
              >
                {/* Cabecera de la Partitura */}
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-black/5 pb-4">
                  <div>
                    <div className="flex items-center gap-2 mb-1.5">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] px-2.5 py-0.5 rounded-full font-extrabold font-montserrat uppercase ${
                          s.status === "IN_REVIEW"
                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                            : s.status === "APPROVED"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : s.status === "ARCHIVED"
                            ? "bg-slate-100 text-slate-700 border border-slate-300"
                            : "bg-rose-50 text-rose-700 border border-rose-200"
                        }`}
                      >
                        {s.status === "IN_REVIEW" && (
                          <span className="material-symbols-outlined text-xs">hourglass_top</span>
                        )}
                        {s.status === "APPROVED" && (
                          <span className="material-symbols-outlined text-xs">check_circle</span>
                        )}
                        {s.status === "REJECTED" && (
                          <span className="material-symbols-outlined text-xs">cancel</span>
                        )}
                        {s.status === "ARCHIVED" && (
                          <span className="material-symbols-outlined text-xs">inventory_2</span>
                        )}
                        {s.status === "IN_REVIEW"
                          ? "En Revisión Técnica"
                          : s.status === "APPROVED"
                          ? "Aprobada & Publicada"
                          : s.status === "ARCHIVED"
                          ? "Despublicada / Retirada"
                          : "Rechazada"}
                      </span>

                      <span className="text-[10px] text-slate-400 font-mono">
                        ID: {s.id.slice(0, 12)}...
                      </span>
                    </div>

                    <h2 className="text-xl sm:text-2xl font-black font-montserrat text-[#111C2D]">
                      {s.title}
                    </h2>
                    <p className="text-xs text-[#0071BC] font-bold mt-0.5">
                      Compositor: {composerName} {s.composer?.email && `(${s.composer.email})`}
                    </p>
                  </div>

                  {/* Botones de Acción */}
                  <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
                    {/* Botón Descargar PDF Maestro */}
                    {(s.original_pdf_url || s.preview_pdf_url) && (
                      <a
                        href={getPdfUrl(s.original_pdf_url || s.preview_pdf_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={`${s.slug || "partitura"}-master.pdf`}
                        className="px-4 py-2.5 bg-[#0071BC] hover:bg-[#005a96] text-white font-extrabold text-xs rounded-xl transition font-montserrat flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <span className="material-symbols-outlined text-base">picture_as_pdf</span>
                        <span>Descargar PDF Maestro</span>
                      </a>
                    )}

                    {/* Botón Inspeccionar Muestras */}
                    <button
                      type="button"
                      onClick={() => setInspectingScore(s)}
                      className="px-4 py-2.5 bg-[#F0F3FF] hover:bg-slate-200 text-[#111C2D] font-bold text-xs rounded-xl transition font-montserrat flex items-center gap-1.5 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-base text-[#0071BC]">visibility</span>
                      <span>Inspeccionar Muestras</span>
                    </button>

                    {/* Botón Editar Textos / Ortografía */}
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => openScoreEditorialModal(s)}
                      className="px-4 py-2.5 bg-white hover:bg-[#0071BC] text-[#0071BC] hover:text-white border border-[#0071BC]/25 font-bold text-xs rounded-xl transition font-montserrat flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
                      title="Corregir ortografía del título, reseña musicológica o ficha técnica sin cambiar el estado"
                    >
                      <span className="material-symbols-outlined text-base">spellcheck</span>
                      <span>Editar Textos</span>
                    </button>

                    {s.status !== "APPROVED" && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => handleApprove(s)}
                        className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl shadow-md transition font-montserrat flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-base">check_circle</span>
                        <span>{s.status === "ARCHIVED" ? "Reactivar & Publicar" : "Aprobar Obra"}</span>
                      </button>
                    )}

                    {s.status === "APPROVED" && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => {
                          setSelectedScoreForUnpublish(s);
                          setUnpublishReason("");
                        }}
                        className="px-4 py-2.5 bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100 font-bold text-xs rounded-xl transition font-montserrat flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-base">archive</span>
                        <span>Despublicar de Tienda</span>
                      </button>
                    )}

                    {s.status !== "REJECTED" && s.status !== "ARCHIVED" && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={() => {
                          setSelectedScoreForReject(s);
                          setRejectionReason(s.rejection_notes || "");
                        }}
                        className="px-4 py-2.5 bg-rose-50 text-[#C1272D] border border-rose-200 hover:bg-rose-100 font-bold text-xs rounded-xl transition font-montserrat flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-base">cancel</span>
                        <span>Rechazar con Observaciones</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Observaciones si está rechazada */}
                {s.status === "REJECTED" && s.rejection_notes && (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
                    <strong className="block font-montserrat uppercase text-[10px] text-rose-800 mb-1">
                      📝 Observaciones Registradas para el Compositor:
                    </strong>
                    <p className="italic">{s.rejection_notes}</p>
                  </div>
                )}

                {/* Información si está archivada / despublicada */}
                {s.status === "ARCHIVED" && (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 space-y-1">
                    <strong className="block font-montserrat uppercase text-[10px] text-slate-700">
                      📦 Obra Retirada de la Tienda {s.unpublished_by === "composer" ? "(por el Compositor)" : "(por la Administración)"}:
                    </strong>
                    {s.unpublish_reason && (
                      <p className="italic text-slate-700 font-medium">"{s.unpublish_reason}"</p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      {s.unpublished_at && `Fecha: ${new Date(s.unpublished_at).toLocaleString("es-CO")} · `}
                      Nota: Los compradores históricos conservan su derecho a descargar la licencia digital ya adquirida.
                    </p>
                  </div>
                )}

                {/* Grid Ficha Técnica */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs text-[#4C4546] bg-[#F0F3FF]/60 p-4 rounded-xl border border-black/5">
                  <div>
                    <span className="block font-bold text-[#111C2D] font-montserrat">Categoría:</span>
                    <span>{s.genre || "Piano Solo"}</span>
                  </div>
                  <div>
                    <span className="block font-bold text-[#111C2D] font-montserrat">Instrumentación:</span>
                    <span>{s.instrumentation || "Piano Solo"}</span>
                  </div>
                  <div>
                    <span className="block font-bold text-[#111C2D] font-montserrat">Nivel de Dificultad:</span>
                    <span>{s.difficulty || "No especificado"}</span>
                  </div>
                  <div>
                    <span className="block font-bold text-[#111C2D] font-montserrat">Precio Catálogo:</span>
                    <span className="font-mono text-[#111C2D] font-bold">
                      {Number(s.price_cop ?? 0) === 0
                        ? "Gratis ($0 COP · Dominio Público)"
                        : `$${Number(s.price_cop).toLocaleString("es-CO")} COP ($${Number(s.price_usd ?? 0)} USD)`}
                    </span>
                  </div>
                  <div>
                    <span className="block font-bold text-[#111C2D] font-montserrat">Páginas:</span>
                    <span>{s.pages_count || 4} págs.</span>
                  </div>
                </div>

                {/* Reseña Musicológica (ES / EN) con acceso rápido de edición ortográfica */}
                <div className="p-4 bg-[#F0F3FF]/40 rounded-xl border border-black/5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[#0071BC] text-base">description</span>
                      <span className="text-xs font-extrabold font-montserrat text-[#111C2D]">
                        Reseña Musicológica / Notas al Programa
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openScoreEditorialModal(s)}
                      className="text-[11px] font-bold font-montserrat text-[#0071BC] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm">edit</span>
                      <span>Corregir Ortografía / Redacción</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="bg-white p-3 rounded-lg border border-black/5">
                      <span className="block font-bold text-[#111C2D] font-montserrat mb-1 text-[11px]">🇨🇴 Español:</span>
                      <p className="text-[#4C4546] leading-relaxed whitespace-pre-line">
                        {s.description_es?.trim()
                          ? s.description_es
                          : <span className="italic text-slate-400">Sin reseña musicológica registrada.</span>}
                      </p>
                    </div>
                    <div className="bg-white p-3 rounded-lg border border-black/5">
                      <span className="block font-bold text-[#111C2D] font-montserrat mb-1 text-[11px]">🇺🇸 English:</span>
                      <p className="text-[#4C4546] leading-relaxed whitespace-pre-line">
                        {s.description_en?.trim()
                          ? s.description_en
                          : <span className="italic text-slate-400">No English program notes registered.</span>}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Muestra de Audio / Enlace compartido por el compositor para moderación */}
                {(() => {
                  const rawAudioUrl = s.audio_sample_url || (s as any).audio_preview_url;
                  const audioEmbed = parseAdminAudioEmbed(rawAudioUrl);
                  if (!audioEmbed) return null;

                  return (
                    <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-xl space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[#0071BC] text-white flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-base">headphones</span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-extrabold text-[#111C2D] block font-montserrat">
                              Muestra de Audio / Video Compartida por el Compositor
                            </span>
                            <a
                              href={audioEmbed.rawUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] text-[#0071BC] hover:underline font-mono block truncate"
                              title={audioEmbed.rawUrl}
                            >
                              {audioEmbed.rawUrl}
                            </a>
                          </div>
                        </div>

                        <a
                          href={audioEmbed.rawUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white hover:bg-[#0071BC] text-[#0071BC] hover:text-white border border-[#0071BC]/25 rounded-xl text-[11px] font-bold font-montserrat transition shrink-0 shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">open_in_new</span>
                          <span>Abrir Enlace</span>
                        </a>
                      </div>

                      {audioEmbed.type === "youtube" && (
                        <div className="rounded-xl overflow-hidden border border-black/10 aspect-video max-w-lg bg-black">
                          <iframe
                            src={audioEmbed.embedUrl}
                            title={`Audio de ${s.title}`}
                            className="w-full h-full"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                          />
                        </div>
                      )}

                      {audioEmbed.type === "spotify" && (
                        <iframe
                          src={audioEmbed.embedUrl}
                          title={`Spotify - ${s.title}`}
                          className="w-full h-[152px] rounded-xl border border-black/10"
                          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                          loading="lazy"
                        />
                      )}

                      {audioEmbed.type === "soundcloud" && (
                        <iframe
                          src={audioEmbed.embedUrl}
                          title={`SoundCloud - ${s.title}`}
                          className="w-full h-[140px] rounded-xl border border-black/10"
                          scrolling="no"
                          allow="autoplay"
                        />
                      )}

                      {audioEmbed.type === "audio" && (
                        <audio
                          controls
                          crossOrigin="anonymous"
                          preload="none"
                          src={audioEmbed.srcUrl}
                          className="w-full h-9"
                        />
                      )}
                    </div>
                  );
                })()}

                {/* Miniaturas de Muestras Protegidas */}
                {s.preview_images && s.preview_images.length > 0 && (
                  <div>
                    <span className="text-[11px] font-bold text-slate-700 block mb-2 font-montserrat uppercase tracking-wider">
                      Muestras Protegidas Generadas ({s.preview_images.length} imágenes difuminadas con marca de agua):
                    </span>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                      {s.preview_images.map((img, idx) => (
                        <div
                          key={idx}
                          onClick={() => setInspectingScore(s)}
                          className="relative rounded-lg overflow-hidden border border-slate-200 shadow-2xs aspect-[3/4] bg-slate-50 cursor-pointer hover:ring-2 hover:ring-[#0071BC] transition"
                        >
                          <img src={img} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover" />
                          <span className="absolute bottom-1 right-1 bg-black/70 text-white text-[8px] font-bold px-1 rounded">
                            Pág. {idx + 1}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL DE RECHAZO CON OBSERVACIONES */}
      {selectedScoreForReject && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full border border-slate-200 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-rose-700">
                <span className="material-symbols-outlined text-2xl">warning</span>
                <h3 className="text-base font-black font-montserrat">Rechazar Partitura</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedScoreForReject(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Indica detalladamente las observaciones técnicas o curatoriales para que el compositor{" "}
              <strong>
                {selectedScoreForReject.composer?.artistic_name || selectedScoreForReject.composer?.full_name}
              </strong>{" "}
              pueda corregir la obra <strong>"{selectedScoreForReject.title}"</strong>. Se le enviará una notificación por correo electrónico.
            </p>

            <form onSubmit={handleConfirmReject} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1 font-montserrat">
                  Observaciones para el Compositor *
                </label>
                <textarea
                  required
                  rows={4}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Ej: El archivo PDF contiene páginas cortadas o resolución inferior a 600 DPI. Por favor verificar numeración de compases y adjuntar armadura completa."
                  className="w-full text-xs p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none font-inter"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedScoreForReject(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 font-montserrat cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold uppercase tracking-wider font-montserrat shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-sm">send</span>
                  <span>Confirmar y Enviar Correo</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE DESPUBLICACIÓN / RETIRO DE OBRA POR ADMIN */}
      {selectedScoreForUnpublish && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full border border-slate-200 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 text-amber-800">
                <span className="material-symbols-outlined text-2xl">archive</span>
                <h3 className="text-lg font-bold font-montserrat">
                  Despublicar Obra de la Tienda
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedScoreForUnpublish(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="text-xs text-[#4C4546] space-y-1">
              <p>
                Obra: <strong className="text-[#111C2D]">{selectedScoreForUnpublish.title}</strong>
              </p>
              <p>
                Compositor:{" "}
                <strong className="text-[#111C2D]">
                  {selectedScoreForUnpublish.composer?.artistic_name ||
                    selectedScoreForUnpublish.composer?.full_name ||
                    "Compositor"}
                </strong>
              </p>
            </div>

            <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <span className="material-symbols-outlined text-sm">info</span>
                <span>Política de Retiro de Tienda:</span>
              </p>
              <p>
                La obra saldrá de inmediato de la tienda pública y del catálogo comercial. Si cuenta con compradores históricos, ellos conservan su derecho a descargar la licencia digital adquirida. Se enviará un correo oficial al compositor informando el motivo del retiro.
              </p>
            </div>

            <form onSubmit={handleConfirmUnpublish} className="space-y-4">
              <div>
                <label className="block text-xs font-bold font-montserrat text-[#111C2D] mb-1.5">
                  Motivo de la Despublicación / Retiro *
                </label>
                <textarea
                  required
                  rows={4}
                  value={unpublishReason}
                  onChange={(e) => setUnpublishReason(e.target.value)}
                  placeholder="Describe las razones por las cuales se retira esta obra de la tienda (ej. solicitud del autor, revisión editorial requerida, conflicto de derechos, etc.). Este mensaje llegará al correo del compositor."
                  className="w-full text-xs p-3 rounded-xl border border-black/10 bg-slate-50 focus:bg-white focus:border-[#0071BC] focus:outline-none transition resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={() => setSelectedScoreForUnpublish(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 font-montserrat cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={actionLoading || !unpublishReason.trim()}
                  className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold font-montserrat transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-md"
                >
                  {actionLoading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Despublicando...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-sm">archive</span>
                      <span>Confirmar y Notificar al Autor</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE EDICIÓN EDITORIAL / ORTOGRÁFICA DE PARTITURA POR ADMIN */}
      {editingScoreText && (
        <div
          onClick={() => !savingEditorial && setEditingScoreText(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl p-6 sm:p-8 max-w-2xl w-full border border-slate-200 shadow-2xl space-y-5 my-8 text-[#111C2D]"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-black font-montserrat text-[#111C2D] flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#0071BC]">spellcheck</span>
                  <span>Edición Editorial de Partitura</span>
                </h3>
                <p className="text-xs text-[#4C4546] mt-0.5">
                  Corrige faltas de ortografía o redacción sin rechazar la obra ni alterar su estado actual ({editingScoreText.status}).
                </p>
              </div>
              <button
                type="button"
                disabled={savingEditorial}
                onClick={() => setEditingScoreText(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleSaveScoreEditorial} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                  Título de la Obra *
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                  Instrumentación
                </label>
                <input
                  type="text"
                  value={editInstrumentation}
                  onChange={(e) => setEditInstrumentation(e.target.value)}
                  placeholder="ej. Piano solo, piano y violín..."
                  className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#111C2D] mb-1 font-montserrat">
                  🇨🇴 Reseña Musicológica / Notas al Programa (Español)
                </label>
                <textarea
                  rows={5}
                  value={editDescEs}
                  onChange={(e) => setEditDescEs(e.target.value)}
                  placeholder="Dejar vacío si no tiene reseña musicológica..."
                  className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC] leading-relaxed"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="block font-bold text-[#111C2D] font-montserrat">
                    🇺🇸 Program Notes (English)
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
                  value={editDescEn}
                  disabled={editAutoTranslateEn}
                  onChange={(e) => setEditDescEn(e.target.value)}
                  placeholder={
                    editAutoTranslateEn
                      ? "Se generará automáticamente a partir del texto en español al guardar..."
                      : "Dejar vacío si no tiene notas en inglés..."
                  }
                  className="w-full px-3.5 py-2.5 bg-[#F0F3FF] border border-black/10 rounded-xl font-medium text-[#111C2D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0071BC] leading-relaxed disabled:opacity-60"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  disabled={savingEditorial}
                  onClick={() => setEditingScoreText(null)}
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

      {/* MODAL DE INSPECCIÓN DE MUESTRAS */}
      {inspectingScore && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-3xl w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black font-montserrat text-[#111C2D]">
                  Inspección: {inspectingScore.title}
                </h3>
                <p className="text-xs text-[#0071BC] font-bold">
                  {inspectingScore.composer?.artistic_name || inspectingScore.composer?.full_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingScore(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Banner de Descarga del Archivo Maestro PDF */}
            {(inspectingScore.original_pdf_url || inspectingScore.preview_pdf_url) && (
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#0071BC] text-white flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-xl">picture_as_pdf</span>
                  </div>
                  <div>
                    <span className="text-xs font-black text-[#111C2D] block font-montserrat">
                      Documento Maestro PDF Completo
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium leading-tight block">
                      Archivo original en alta resolución sin marcas de agua para la revisión del curador editorial.
                    </span>
                  </div>
                </div>
                <a
                  href={getPdfUrl(inspectingScore.original_pdf_url || inspectingScore.preview_pdf_url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={`${inspectingScore.slug || "partitura"}-master.pdf`}
                  className="px-4 py-2.5 bg-[#0071BC] hover:bg-[#005a96] text-white text-xs font-extrabold rounded-xl font-montserrat flex items-center gap-1.5 shadow-xs shrink-0"
                >
                  <span className="material-symbols-outlined text-base">download</span>
                  <span>Descargar PDF Maestro</span>
                </a>
              </div>
            )}

            {/* Audio de Referencia en el Modal de Inspección */}
            {(inspectingScore.audio_sample_url || (inspectingScore as any).audio_preview_url) && (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-[#0071BC] text-white flex items-center justify-center shrink-0 shadow-sm">
                  <span className="material-symbols-outlined text-xl">audiotrack</span>
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-xs font-black text-[#111C2D] block font-montserrat">
                    Audio de Referencia / Grabación de la Obra
                  </span>
                  <audio
                    controls
                    crossOrigin="anonymous"
                    preload="metadata"
                    src={getPdfUrl(inspectingScore.audio_sample_url || (inspectingScore as any).audio_preview_url)}
                    className="w-full h-8 mt-1.5"
                  />
                </div>
              </div>
            )}

            {/* Muestras con marca de agua */}
            <div className="space-y-4">
              <span className="text-xs font-bold text-slate-700 block font-montserrat">
                Muestras Difuminadas con Marca de Agua (Visualización para Tienda):
              </span>

              {inspectingScore.preview_images && inspectingScore.preview_images.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {inspectingScore.preview_images.map((img, i) => (
                    <div key={i} className="border border-slate-200 rounded-xl overflow-hidden shadow-sm aspect-[3/4]">
                      <img src={img} alt={`Pág ${i + 1}`} className="w-full h-full object-contain bg-slate-50" />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">No se adjuntaron vistas previas para esta obra.</p>
              )}
            </div>

            {/* Acciones Rápidas en el Modal */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <span className="text-xs text-slate-500 font-mono">
                Estado Actual: <strong className="text-slate-800">{inspectingScore.status}</strong>
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInspectingScore(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cerrar
                </button>
                {inspectingScore.status !== "APPROVED" && (
                  <button
                    type="button"
                    onClick={() => {
                      const s = inspectingScore;
                      setInspectingScore(null);
                      handleApprove(s);
                    }}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl font-montserrat flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-sm">check</span>
                    Aprobar Ahora
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
