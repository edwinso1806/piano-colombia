"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useLanguage } from "@/context/LanguageContext";
import { useCart } from "@/context/CartContext";
import { useAlert } from "@/context/AlertContext";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import SaveScoreButton from "@/components/SaveScoreButton";
import { resolveMediaUrl } from "@/lib/api-client";
import { translateDynamic } from "@/lib/translate-client";
import { getRealisticScorePriceUSD } from "@/lib/exchange-rate-service";

interface PartituraDetailClientProps {
  score: {
    id: string;
    title: string;
    slug?: string;
    genre?: string;
    category?: string;
    difficulty?: string;
    level?: string;
    priceCOP: number;
    priceUSD: number;
    price_cop?: number;
    price_usd?: number;
    description?: string;
    description_es?: string;
    description_en?: string;
    instrumentation?: string;
    tonality?: string;
    pages_count?: number;
    audio_sample_url?: string;
    preview_images?: string[];
    composer?: {
      id?: string;
      name?: string;
      artistic_name?: string;
      full_name?: string;
      slug?: string;
      bio_es?: string;
      bio_en?: string;
      photo_url?: string;
    };
  };
}

const SCORE_DESCRIPTIONS_EN_FALLBACK: Record<string, string> = {
  "les-patineurs-el-vals-de-los-patinadores-909":
    "Waldteufel was inspired by watching people glide elegantly across the ice rink of the Cercle des Patineurs in the Bois de Boulogne (the famous forest of Paris). The low temperatures of those harsh Parisian winters turned ice skating into one of high society's favorite recreational pastimes.",
  "obertura-fantasia-romeo-438":
    "Pyotr Ilyich Tchaikovsky's Romeo and Juliet Fantasy-Overture is a programmatic masterpiece structured in free sonata form, conceived for a large romantic orchestra where timbral and dynamic contrasts directly narrate William Shakespeare's tragedy: it begins with a solemn and reflective woodwind chorale embodying Friar Laurence, suddenly bursts into syncopated rhythms and ferocious clashes of percussion and brass illustrating the violent struggle between the Montagues and Capulets, and ascends to one of the most celebrated lyrical passages in music history through a heartbreaking love theme introduced by the English horn and muted violas, finally resolving into a funeral march of timpani that transmutes tragic grief into a deeply moving redemption in B major.",
  "malvaloca":
    "Critical edition of Luis A. Calvo's lyrical masterpiece Op. 12. Marked Andante cantabile, this pasillo encapsulates the romantic elegance and nostalgic intimacy of early 20th-century Colombian piano heritage.",
  "intermezzo-no-1-lejano-azul":
    "The pinnacle of Colombian romantic piano literature. A deeply expressive, lyrical work featuring exquisite cantabile melodies and refined harmonic colors.",
  "pasillo-colombiano-no-1":
    "A benchmark work of Colombian musical impressionism with distinct syncopated rhythms, brilliant keyboard figurations, and vibrant rhythmic drive.",
  "bambuco-el-fusagasugueno":
    "A refined salon bambuco featuring traditional 6/8 vs 3/4 polyrhythms, rich syncopations, and charming regional melodic phrasing.",
};

function formatTonality(tonality?: string, isEn?: boolean): string {
  if (!tonality) return isEn ? "C major" : "Do mayor";
  if (!isEn) return tonality;
  
  const map: Record<string, string> = {
    "do mayor": "C major",
    "do menor": "C minor",
    "do sostenido menor": "C# minor",
    "do# menor": "C# minor",
    "re mayor": "D major",
    "re menor": "D minor",
    "re bemol mayor": "Db major",
    "mi mayor": "E major",
    "mi menor": "E minor",
    "mi bemol mayor": "Eb major",
    "mi bemol menor": "Eb minor",
    "fa mayor": "F major",
    "fa menor": "F minor",
    "fa sostenido menor": "F# minor",
    "fa# menor": "F# minor",
    "sol mayor": "G major",
    "sol menor": "G minor",
    "la mayor": "A major",
    "la menor": "A minor",
    "la bemol mayor": "Ab major",
    "si mayor": "B major",
    "si menor": "B minor",
    "si bemol mayor": "Bb major",
    "si bemol menor": "Bb minor",
  };
  
  const lower = tonality.trim().toLowerCase();
  return map[lower] || tonality;
}

function formatDifficulty(diff?: string, isEn?: boolean): string {
  if (!diff) return isEn ? "Intermediate" : "Intermedio";
  if (!isEn) return diff;
  
  let formatted = diff;
  formatted = formatted.replace(/principiante/gi, "Beginner");
  formatted = formatted.replace(/intermedio/gi, "Intermediate");
  formatted = formatted.replace(/avanzado/gi, "Advanced");
  formatted = formatted.replace(/virtuoso/gi, "Virtuoso");
  formatted = formatted.replace(/nivel/gi, "Level");
  return formatted;
}

function getAudioEmbedInfo(rawUrl?: string) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const url = rawUrl.trim();
  if (!url) return null;

  // 1. YouTube (videos normales, shorts, enlaces acortados)
  const ytMatch = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/i);
  if (ytMatch) {
    return {
      type: "youtube" as const,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?autoplay=0&rel=0`,
      originalUrl: url,
    };
  }

  // 2. Spotify (tracks, albums, playlists, episodes, con o sin prefijo internacional)
  if (url.includes("spotify.com")) {
    try {
      const parsed = new URL(url);
      let pathname = parsed.pathname.replace(/^\/intl-[a-z]{2}\//i, "/");
      if (!pathname.startsWith("/embed/")) {
        pathname = `/embed${pathname.startsWith("/") ? "" : "/"}${pathname}`;
      }
      return {
        type: "spotify" as const,
        embedUrl: `https://open.spotify.com${pathname}`,
        originalUrl: url,
      };
    } catch {
      // fallback si la URL no es parseable
    }
  }

  // 3. SoundCloud
  if (url.includes("soundcloud.com") || url.includes("snd.sc")) {
    return {
      type: "soundcloud" as const,
      embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&color=%230071bc&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false`,
      originalUrl: url,
    };
  }

  // 4. Audio directo (mp3, wav, ogg, archivo local /media?, Cloudflare R2)
  const isDirectAudio = 
    url.match(/\.(mp3|wav|ogg|m4a|aac|flac)(\?.*)?$/i) ||
    url.includes("/media?") || 
    url.includes("r2.cloudflarestorage") || 
    url.includes("blob:") || 
    url.startsWith("data:audio") ||
    !url.startsWith("http");

  return {
    type: isDirectAudio ? ("direct" as const) : ("other" as const),
    embedUrl: resolveMediaUrl(url),
    originalUrl: url,
  };
}

export default function PartituraDetailClient({ score }: PartituraDetailClientProps) {
  const { t, language } = useLanguage();
  const isEn = language === "en";
  const { addToCart, cart } = useCart();
  const { showAlert } = useAlert();
  const [selectedPageIndex, setSelectedPageIndex] = useState(0);
  const [isAddingToCart, setIsAddingToCart] = useState(false);
  const [isAlertActive, setIsAlertActive] = useState(false);
  const [clientTranslatedDesc, setClientTranslatedDesc] = useState<{ es?: string; en?: string }>({});
  const [failedImageIndices, setFailedImageIndices] = useState<Record<number, boolean>>({});

  // Estados del reproductor de audio en la propia página
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioDuration, setAudioDuration] = useState<number | null>(null);
  const [audioCurrentTime, setAudioCurrentTime] = useState<number>(0);

  const formatAudioTime = (sec: number) => {
    if (isNaN(sec) || !isFinite(sec)) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const audioEmbed = getAudioEmbedInfo(score.audio_sample_url);

  const realisticUSD = getRealisticScorePriceUSD(score.priceCOP ?? score.price_cop ?? 45000, score.priceUSD);

  const alertTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (alertTimerRef.current) {
        clearTimeout(alertTimerRef.current);
      }
    };
  }, []);

  const handleAddToCart = async () => {
    if (isAddingToCart || isAlertActive) return;
    setIsAddingToCart(true);

    await new Promise((resolve) => setTimeout(resolve, 350));

    addToCart({
      id: score.id,
      title: score.title,
      composer: composerName,
      composerId: score.composer?.id || "",
      category: (score.genre || score.category || "Piano Solo") as any,
      level: (score.difficulty || score.level || "Intermedio") as any,
      priceCOP: score.priceCOP ?? score.price_cop ?? 45000,
      priceUSD: realisticUSD,
      slug: score.slug || score.id,
      previewPages: previews,
      mediaUrl: resolveMediaUrl(score.audio_sample_url) || "",
      description: score.description || "",
      tags: [],
    });

    setIsAddingToCart(false);
    setIsAlertActive(true);

    const alertDuration = 3500;

    showAlert({
      type: "success",
      title: isEn ? "Item Added" : "Añadido al Carrito",
      message: isEn
        ? `"${score.title}" has been added to your cart.`
        : `"${score.title}" ha sido agregada exitosamente a tu carrito de compras.`,
      duration: alertDuration,
      onClose: () => {
        if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
        setIsAlertActive(false);
      },
      action: {
        label: isEn ? "View Cart" : "Ver Carrito",
        onClick: () => {
          window.location.href = "/carrito";
        },
      },
    });

    if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    alertTimerRef.current = setTimeout(() => {
      setIsAlertActive(false);
    }, alertDuration + 50);
  };

  useEffect(() => {
    let active = true;
    const rawEs = (score.description_es || score.description || "").trim();
    const rawEn = (score.description_en || "").trim();
    const targetLang: "es" | "en" = isEn ? "en" : "es";

    if (isEn) {
      // Si no hay versión en inglés o es idéntica a la de español, traducir automáticamente vía /api/translate
      const needsEn = rawEs && (!rawEn || rawEn.toLowerCase() === rawEs.toLowerCase());
      if (needsEn && !clientTranslatedDesc.en) {
        translateDynamic(rawEs, "en").then((tr) => {
          if (active && tr) setClientTranslatedDesc((prev) => ({ ...prev, en: tr }));
        });
      }
    } else {
      // Si solo existe texto en inglés o está redactado en inglés, traducir automáticamente a español
      const source = rawEs || rawEn;
      if (source && (!rawEs || rawEs.toLowerCase() === rawEn.toLowerCase()) && !clientTranslatedDesc.es) {
        translateDynamic(source, "es").then((tr) => {
          if (active && tr) setClientTranslatedDesc((prev) => ({ ...prev, es: tr }));
        });
      }
    }

    return () => {
      active = false;
    };
  }, [isEn, score.description_en, score.description_es, score.description]);

  const rawPreviews = Array.isArray(score.preview_images)
    ? score.preview_images
    : (typeof score.preview_images === "string" ? [score.preview_images] : []);
  const previews = rawPreviews.map((url: string) => resolveMediaUrl(url)).filter(Boolean);

  const composerName =
    score.composer?.artistic_name ||
    score.composer?.name ||
    score.composer?.full_name ||
    "Maestro Piano Colombia";

  const composerSlug = score.composer?.slug || score.composer?.id || "maestros";

  const rawDescEs = (score.description_es || score.description || "").trim();
  const rawDescEn = (score.description_en || "").trim();
  const hasDistinctEn = Boolean(rawDescEn && rawDescEn.toLowerCase() !== rawDescEs.toLowerCase());

  const description = (
    isEn
      ? (hasDistinctEn ? rawDescEn : "") ||
        clientTranslatedDesc.en ||
        (score.slug && SCORE_DESCRIPTIONS_EN_FALLBACK[score.slug]) ||
        SCORE_DESCRIPTIONS_EN_FALLBACK[score.id] ||
        rawDescEn ||
        rawDescEs ||
        ""
      : clientTranslatedDesc.es || rawDescEs || rawDescEn || ""
  ).trim();

  const tonalityLabel = formatTonality(score.tonality, isEn);
  const difficultyLabel = formatDifficulty(score.difficulty || score.level, isEn);

  return (
    <div className="min-h-screen bg-[#F9F9FF] text-[#111C2D] flex flex-col font-inter selection:bg-[#FBB03B] selection:text-[#111C2D]">
      <Header activePage="tienda" />

      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 py-10 w-full grid grid-cols-1 lg:grid-cols-12 gap-10">
        
        {/* Columna Izquierda: Visor Interactivo de Muestras Protegidas */}
        <div className="lg:col-span-7 flex flex-col gap-5">
          
          {/* Barra superior de estado de la muestra */}
          <div className="flex flex-wrap justify-between items-center bg-white p-4 rounded-2xl border border-black/5 shadow-2xs gap-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[#0071BC] text-lg">verified_user</span>
              <span className="text-xs font-bold font-montserrat text-[#111C2D]">
                {t("score.preview_sample", "Muestras Protegidas de la Partitura")}
              </span>
            </div>

            {/* Paginador si hay múltiples previews generados */}
            {previews.length > 1 && (
              <div className="flex items-center gap-1.5">
                {previews.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedPageIndex(idx)}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer font-montserrat ${
                      selectedPageIndex === idx
                        ? "bg-[#0071BC] text-white shadow-xs"
                        : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                    }`}
                  >
                    {language === "en" ? `Page ${idx + 1}` : `Pág. ${idx + 1}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Contenedor del Preview Proporcional */}
          <div className="relative w-full max-w-xl mx-auto bg-[#F8F9FA] rounded-2xl overflow-hidden border border-black/10 shadow-[0_8px_30px_rgba(0,0,0,0.06)] flex flex-col justify-between">
            {previews.length > 0 && !failedImageIndices[selectedPageIndex] ? (
              <div className="relative w-full p-4 sm:p-6 bg-slate-100/50 flex items-center justify-center min-h-[380px] max-h-[600px]">
                <div className="relative inline-flex items-center justify-center max-w-full">
                  <img
                    src={previews[selectedPageIndex]}
                    alt={`${score.title} - ${isEn ? "Page" : "Página"} ${selectedPageIndex + 1}`}
                    className="max-h-[550px] w-auto h-auto max-w-full object-contain rounded shadow-md select-none pointer-events-none"
                    onError={() => {
                      setFailedImageIndices((prev) => ({ ...prev, [selectedPageIndex]: true }));
                    }}
                  />
                  {/* Sello editorial localizado sobre la zona difuminada (cubre también sellos previos en ES) */}
                  <div className="pointer-events-none select-none absolute left-1/2 top-[72.5%] -translate-x-1/2 -translate-y-1/2 w-[84%] max-w-[360px] bg-[#111C2D] border-2 border-[#FBB03B] rounded-xl px-3 py-2 sm:py-2.5 text-center shadow-[0_6px_18px_rgba(0,0,0,0.35)] z-20">
                    <p className="text-[9px] sm:text-[10px] font-black tracking-wide uppercase text-[#FBB03B] font-montserrat leading-tight">
                      {isEn
                        ? `PIANO COLOMBIA · PROTECTED EDITORIAL SAMPLE (PAGE ${selectedPageIndex + 1})`
                        : `PIANO COLOMBIA · MUESTRA EDITORIAL PROTEGIDA (PÁG. ${selectedPageIndex + 1})`}
                    </p>
                    <p className="text-[8px] sm:text-[9.5px] font-semibold text-white/95 mt-0.5 leading-snug">
                      {t(
                        "score.protected_badge_subtitle",
                        "Adquiere la partitura original para acceder al contenido completo y de alta resolución"
                      )}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              /* Visualizador Urtext Simulado Fallback */
              <div className="relative w-full aspect-[3/4] max-h-[520px] flex flex-col justify-between p-6 sm:p-8 text-[#111C2D] select-none bg-white">
                <div className="absolute inset-0 bg-white/40 backdrop-blur-[3px] pointer-events-none z-10"></div>
                <div className="absolute inset-0 pointer-events-none z-20 flex items-center justify-center rotate-[-35deg] opacity-20">
                  <span className="text-3xl sm:text-4xl font-black tracking-widest text-[#C1272D] uppercase whitespace-nowrap font-montserrat">
                    {isEn ? "PIANO COLOMBIA — PROTECTED SAMPLE" : "PIANO COLOMBIA — MUESTRA PROTEGIDA"}
                  </span>
                </div>
                <div className="relative z-0 opacity-40 filter blur-[1px]">
                  <div className="text-center mb-6">
                    <h3 className="text-lg font-bold font-serif tracking-widest uppercase">{score.title}</h3>
                    <p className="text-xs font-serif italic mt-1">
                      {isEn ? "For Piano Solo" : "Para Piano Solo"} — {composerName}
                    </p>
                  </div>
                  <div className="space-y-4">
                    {[1, 2, 3, 4].map((p) => (
                      <div key={p} className="space-y-1">
                        <div className="h-0.5 bg-[#111C2D] w-full"></div>
                        <div className="h-0.5 bg-[#111C2D] w-full"></div>
                        <div className="h-0.5 bg-[#111C2D] w-full"></div>
                        <div className="h-0.5 bg-[#111C2D] w-full"></div>
                        <div className="h-0.5 bg-[#111C2D] w-full"></div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Aviso inferior de protección editorial */}
            <div className="bg-[#111C2D]/95 backdrop-blur-md p-3 text-center border-t border-[#FBB03B]/30 text-white z-30">
              <p className="text-[11px] font-medium text-slate-200 flex items-center justify-center gap-1.5">
                <span className="material-symbols-outlined text-sm text-[#FBB03B]">lock</span>
                {t(
                  "score.preview_disclaimer",
                  "Las páginas mostradas contienen difuminado y marca de agua como medida de protección editorial. Al comprar, recibirás el archivo PDF completo en alta definición sin marcas de agua."
                )}
              </p>
            </div>
          </div>

          {/* Audio Preview Embebido en la propia página (YouTube, Spotify, SoundCloud, MP3 Nativo) */}
          {audioEmbed && (
            <div className="bg-white rounded-2xl border border-black/5 shadow-[0_4px_20px_rgba(0,0,0,0.03)] overflow-hidden">
              {audioEmbed.type === "youtube" && (
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <span className="material-symbols-outlined text-base">play_circle</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-extrabold text-[#0071BC] uppercase tracking-wider font-montserrat block">
                          {isEn ? "Live Audio / Video (YouTube)" : "Muestra en Vivo (YouTube)"}
                        </span>
                        <span className="text-xs font-bold text-[#111C2D] truncate font-montserrat block">
                          {score.title} — {composerName}
                        </span>
                      </div>
                    </div>
                    <a
                      href={audioEmbed.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-[#0071BC] hover:underline font-bold font-montserrat flex items-center gap-1 shrink-0"
                    >
                      <span>YouTube</span>
                      <span className="material-symbols-outlined text-xs">open_in_new</span>
                    </a>
                  </div>
                  <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-black/10 bg-black shadow-inner">
                    <iframe
                      src={audioEmbed.embedUrl}
                      title={`${score.title} - YouTube Audio Preview`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      className="absolute inset-0 w-full h-full border-0"
                    />
                  </div>
                </div>
              )}

              {audioEmbed.type === "spotify" && (
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#1DB954] text-white flex items-center justify-center shrink-0 shadow-xs">
                        <span className="material-symbols-outlined text-base">music_note</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-extrabold text-[#0071BC] uppercase tracking-wider font-montserrat block">
                          {isEn ? "Spotify Audio Player" : "Reproductor Spotify"}
                        </span>
                        <span className="text-xs font-bold text-[#111C2D] truncate font-montserrat block">
                          {score.title} — {composerName}
                        </span>
                      </div>
                    </div>
                    <a
                      href={audioEmbed.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-[#1DB954] hover:underline font-bold font-montserrat flex items-center gap-1 shrink-0"
                    >
                      <span>Spotify</span>
                      <span className="material-symbols-outlined text-xs">open_in_new</span>
                    </a>
                  </div>
                  <div className="rounded-xl overflow-hidden border border-black/10 bg-slate-900 shadow-inner">
                    <iframe
                      src={audioEmbed.embedUrl}
                      width="100%"
                      height="152"
                      frameBorder="0"
                      allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                      loading="lazy"
                      className="w-full rounded-xl border-0"
                    />
                  </div>
                </div>
              )}

              {audioEmbed.type === "soundcloud" && (
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#FF5500] text-white flex items-center justify-center shrink-0 shadow-xs">
                        <span className="material-symbols-outlined text-base">graphic_eq</span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-extrabold text-[#0071BC] uppercase tracking-wider font-montserrat block">
                          {isEn ? "SoundCloud Audio Player" : "Reproductor SoundCloud"}
                        </span>
                        <span className="text-xs font-bold text-[#111C2D] truncate font-montserrat block">
                          {score.title} — {composerName}
                        </span>
                      </div>
                    </div>
                    <a
                      href={audioEmbed.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-[#FF5500] hover:underline font-bold font-montserrat flex items-center gap-1 shrink-0"
                    >
                      <span>SoundCloud</span>
                      <span className="material-symbols-outlined text-xs">open_in_new</span>
                    </a>
                  </div>
                  <div className="rounded-xl overflow-hidden border border-black/10 shadow-inner">
                    <iframe
                      width="100%"
                      height="166"
                      scrolling="no"
                      frameBorder="no"
                      allow="autoplay"
                      src={audioEmbed.embedUrl}
                      className="w-full border-0"
                    />
                  </div>
                </div>
              )}

              {audioEmbed.type === "direct" && (
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          const audioEl = document.getElementById("score-audio-player") as HTMLAudioElement;
                          if (audioEl) {
                            if (!audioEl.paused) {
                              audioEl.pause();
                              setIsPlayingAudio(false);
                            } else {
                              audioEl.play().then(() => {
                                setIsPlayingAudio(true);
                              }).catch((err) => {
                                console.warn("Reproducción de audio:", err.message);
                              });
                            }
                          }
                        }}
                        className="w-10 h-10 shrink-0 rounded-full bg-[#111C2D] text-[#FBB03B] flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition-all cursor-pointer"
                        title={isPlayingAudio ? "Pausar" : "Reproducir"}
                      >
                        <span className="material-symbols-outlined text-xl">{isPlayingAudio ? "pause" : "play_arrow"}</span>
                      </button>
                      <div className="flex flex-col min-w-0">
                        <span className="text-[10px] font-extrabold text-[#0071BC] uppercase tracking-wider font-montserrat">
                          {t("home.live_sample", "Muestra en Vivo")}
                        </span>
                        <span className="text-xs font-bold text-[#111C2D] truncate font-montserrat">
                          {score.title} — {composerName}
                        </span>
                      </div>
                    </div>

                    {/* Ecualizador de barras animado como en el Home */}
                    <div className="flex items-center gap-1 shrink-0">
                      <span className={`h-2 w-1 bg-[#0071BC] rounded-full transition-all ${isPlayingAudio ? 'animate-pulse' : ''}`}></span>
                      <span className={`h-4 w-1 bg-[#0071BC] rounded-full transition-all ${isPlayingAudio ? 'animate-pulse' : ''}`}></span>
                      <span className={`h-6 w-1 bg-[#FBB03B] rounded-full transition-all ${isPlayingAudio ? 'animate-pulse' : ''}`}></span>
                      <span className={`h-3 w-1 bg-[#C1272D] rounded-full transition-all ${isPlayingAudio ? 'animate-pulse' : ''}`}></span>
                      <span className="text-[10px] text-[#4C4546] font-semibold ml-1 font-mono">
                        {audioDuration ? `${formatAudioTime(audioCurrentTime)} / ${formatAudioTime(audioDuration)}` : "00:00"}
                      </span>
                    </div>
                  </div>

                  {/* Elemento de Audio Nativo HTML5 */}
                  <audio
                    id="score-audio-player"
                    key={audioEmbed.embedUrl}
                    src={audioEmbed.embedUrl}
                    crossOrigin="anonymous"
                    preload="metadata"
                    onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration)}
                    onTimeUpdate={(e) => setAudioCurrentTime(e.currentTarget.currentTime)}
                    onPlay={() => setIsPlayingAudio(true)}
                    onPause={() => setIsPlayingAudio(false)}
                    onEnded={() => {
                      setIsPlayingAudio(false);
                      setAudioCurrentTime(0);
                    }}
                    className="w-full h-8 mt-1"
                    controls
                  />
                </div>
              )}

              {audioEmbed.type === "other" && (
                <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#F0F3FF] flex items-center justify-center text-[#0071BC] shrink-0">
                      <span className="material-symbols-outlined text-xl">headphones</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-extrabold text-[#0071BC] uppercase tracking-wider font-montserrat block">
                        {t("score.listen_sample", "Escuchar Muestra de Audio")}
                      </span>
                      <span className="text-xs font-bold text-[#111C2D] truncate block font-montserrat">
                        {score.title} — {composerName}
                      </span>
                    </div>
                  </div>
                  <a
                    href={audioEmbed.originalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-2 bg-[#0071BC] text-white text-xs font-bold rounded-xl hover:bg-[#005a96] transition flex items-center gap-1.5 font-montserrat shrink-0 shadow-xs"
                  >
                    <span>{isEn ? "Open Audio" : "Abrir Audio"}</span>
                    <span className="material-symbols-outlined text-sm">open_in_new</span>
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Columna Derecha: Ficha de Compra e Información Musicológica */}
        <div className="lg:col-span-5 flex flex-col justify-start">
          <div className="bg-white p-7 sm:p-8 rounded-2xl border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] space-y-6">
            
            <div>
              <span className="text-xs font-extrabold text-[#0071BC] tracking-wider uppercase bg-[#F0F3FF] px-3 py-1 rounded-full border border-[#0071BC]/10 inline-block mb-2 font-montserrat">
                {score.genre || score.category || "Piano Solo"}
              </span>
              <h1 className="text-2xl sm:text-3xl font-black font-montserrat text-[#111C2D] tracking-tight">
                {score.title}
              </h1>
              <p className="text-sm text-[#4C4546] mt-2">
                {t("score.composer", "Compositor")}:{" "}
                <Link href={`/compositores/${composerSlug}`} className="text-[#0071BC] hover:underline font-bold">
                  {composerName}
                </Link>
              </p>
            </div>

            {/* Precio y Nivel */}
            <div className="border-t border-b border-black/5 py-4 flex items-center justify-between">
              <div>
                <span className="text-xs text-[#4C4546] font-medium block">{t("catalog.price", "Precio")}</span>
                {(score.priceCOP ?? score.price_cop ?? 45000) === 0 ? (
                  <div className="text-2xl font-black font-montserrat text-emerald-700">
                    {isEn ? "Free" : "Gratis"}{" "}
                    <span className="text-xs font-semibold text-emerald-600">
                      ($0 COP · {isEn ? "Public Domain" : "Dominio Público"})
                    </span>
                  </div>
                ) : (
                  <div className="text-2xl font-black font-montserrat text-[#111C2D]">
                    ${(score.priceCOP ?? score.price_cop ?? 45000).toLocaleString("es-CO")} COP{" "}
                    <span className="text-xs font-semibold text-[#4C4546]">(${realisticUSD} USD)</span>
                  </div>
                )}
              </div>
              <span className="text-xs px-3 py-1.5 bg-[#FBB03B]/20 text-[#111C2D] border border-[#FBB03B]/40 rounded-full font-extrabold font-montserrat">
                {difficultyLabel}
              </span>
            </div>

            {/* Ficha Técnica */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {score.instrumentation ? (
                <div className="p-3 bg-[#F0F3FF]/60 rounded-xl border border-black/5">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">{isEn ? "Instrumentation" : "Instrumentación"}</span>
                  <span className="font-bold text-slate-800">{score.instrumentation}</span>
                </div>
              ) : null}
              {score.tonality ? (
                <div className="p-3 bg-[#F0F3FF]/60 rounded-xl border border-black/5">
                  <span className="text-slate-400 block text-[10px] font-bold uppercase">{t("score.tonality", "Tonalidad")}</span>
                  <span className="font-bold text-slate-800">{tonalityLabel}</span>
                </div>
              ) : null}
              <div className="p-3 bg-[#F0F3FF]/60 rounded-xl border border-black/5">
                <span className="text-slate-400 block text-[10px] font-bold uppercase">{t("score.pages", "Páginas")}</span>
                <span className="font-bold text-slate-800">
                  {score.pages_count || 4} {isEn ? "pages" : "págs"}
                </span>
              </div>
            </div>

            {/* Descripción / Notas al Programa */}
            {description && (
              <div>
                <h3 className="text-sm font-bold font-montserrat text-[#111C2D] mb-2">
                  {t("score.description", "Reseña Musicológica")}
                </h3>
                <p className="text-xs sm:text-sm text-[#4C4546] font-normal leading-relaxed whitespace-pre-line">
                  {description}
                </p>
              </div>
            )}

            {/* Botones de Compra y Carrito (o Descarga Directa si es Gratuita / Dominio Público) */}
            <div className="space-y-3 pt-2">
              {(score.priceCOP ?? score.price_cop ?? 45000) === 0 ? (
                <a
                  href={`/api/free-download/${encodeURIComponent(score.slug || score.id)}`}
                  download
                  className="w-full py-4 text-center font-extrabold text-xs uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition shadow-md hover:shadow-lg font-montserrat flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-lg">download</span>
                  <span>{isEn ? "Download Free PDF" : "Descargar PDF Gratis"}</span>
                </a>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isAddingToCart || isAlertActive}
                    onClick={handleAddToCart}
                    className={`w-full py-3.5 text-center font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all duration-300 shadow-sm font-montserrat flex items-center justify-center gap-2 border ${
                      isAlertActive
                        ? "bg-emerald-600 text-white border-emerald-600 opacity-95 cursor-not-allowed scale-[0.99]"
                        : isAddingToCart
                        ? "bg-[#0071BC] text-white border-[#0071BC] opacity-85 cursor-wait"
                        : "bg-[#0071BC] hover:bg-[#005a96] text-white border-[#0071BC] cursor-pointer active:scale-95"
                    }`}
                  >
                    {isAddingToCart ? (
                      <>
                        <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                        <span>{isEn ? "Adding to Cart..." : "Agregando al Carrito..."}</span>
                      </>
                    ) : isAlertActive ? (
                      <>
                        <span className="material-symbols-outlined text-base">check_circle</span>
                        <span>{isEn ? "Added to Cart" : "Agregado al Carrito"}</span>
                      </>
                    ) : (
                      <>
                        <span className="material-symbols-outlined text-base">add_shopping_cart</span>
                        <span>{t("catalog.add_to_cart", "Añadir al Carrito")}</span>
                      </>
                    )}
                  </button>

                  <Link
                    href="/checkout"
                    onClick={() => {
                      addToCart({
                        id: score.id,
                        title: score.title,
                        composer: composerName,
                        composerId: score.composer?.id || "",
                        category: (score.genre || score.category || "Piano Solo") as any,
                        level: (score.difficulty || score.level || "Intermedio") as any,
                        priceCOP: score.priceCOP ?? score.price_cop ?? 45000,
                        priceUSD: realisticUSD,
                        slug: score.slug || score.id,
                        previewPages: previews,
                        mediaUrl: score.audio_sample_url || "",
                        description: score.description || "",
                        tags: [],
                      });
                    }}
                    className="w-full py-3.5 text-center block font-extrabold text-xs uppercase tracking-wider bg-[#FBB03B] hover:bg-[#e09b2d] text-[#111C2D] rounded-xl transition shadow-md hover:shadow-lg font-montserrat flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">shopping_bag</span>
                    <span>{t("score.buy_now", "Comprar Ahora & Descargar PDF")}</span>
                  </Link>
                </>
              )}
              
              <SaveScoreButton
                score={{
                  id: score.id,
                  slug: score.slug,
                  title: score.title,
                  composer: composerName,
                  category: score.genre || score.category || "Piano Solo",
                  level: score.difficulty || score.level || "Intermedio",
                  priceCOP: score.priceCOP ?? score.price_cop ?? 45000,
                  priceUSD: realisticUSD,
                }}
                variant="button"
                className="w-full py-3"
              />

              <p className="text-[11px] text-center text-[#4C4546] font-medium flex items-center justify-center gap-1">
                <span className="material-symbols-outlined text-xs text-[#0071BC]">bolt</span>
                <span>{t("score.instant_download_notice", "Descarga digital inmediata post-pago con marca de agua personalizada con tu nombre.")}</span>
              </p>
            </div>

          </div>
        </div>

      </main>

      <Footer />
    </div>
  );
}
