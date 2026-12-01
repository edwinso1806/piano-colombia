"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useLanguage } from "@/context/LanguageContext";
import SaveScoreButton from "@/components/SaveScoreButton";
import { resolveMediaUrl } from "@/lib/api-client";

interface CompositorDetailClientProps {
  composer: {
    id: string;
    artistic_name?: string;
    first_name?: string;
    last_name?: string;
    birth_date?: string | null;
    death_date?: string | null;
    bio_es?: string;
    bio_en?: string;
    region?: string;
    photo_url?: string | null;
    is_featured?: boolean;
    scores?: any[];
  };
}

function formatDifficulty(diff?: string, isEn?: boolean): string {
  if (!diff) return isEn ? "Intermediate" : "Intermedio";
  if (!isEn) return diff;
  let formatted = diff;
  formatted = formatted.replace(/principiante/gi, "Beginner");
  formatted = formatted.replace(/intermedio/gi, "Intermediate");
  formatted = formatted.replace(/avanzado/gi, "Advanced");
  formatted = formatted.replace(/virtuoso/gi, "Virtuoso");
  formatted = formatted.replace(/concierto/gi, "Concert");
  formatted = formatted.replace(/nivel/gi, "Level");
  return formatted;
}

export default function CompositorDetailClient({ composer }: CompositorDetailClientProps) {
  const { t, language } = useLanguage();
  const isEn = language === "en";

  const [translatedBioEn, setTranslatedBioEn] = useState<string | null>(null);
  const [translatedScoreDescs, setTranslatedScoreDescs] = useState<Record<string, string>>({});

  // Traducción automática en cliente si el compositor o sus obras no tienen texto en inglés
  useEffect(() => {
    let active = true;
    if (!isEn) return;

    const translateText = async (text: string): Promise<string | null> => {
      try {
        const res = await fetch(
          `https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=${encodeURIComponent(text)}`
        );
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json) && Array.isArray(json[0])) {
            return json[0].map((s: any) => s[0]).join("");
          }
        }
      } catch (_) {}
      return null;
    };

    if (!composer.bio_en?.trim() && composer.bio_es?.trim() && !translatedBioEn) {
      translateText(composer.bio_es.trim()).then((tr) => {
        if (active && tr) setTranslatedBioEn(tr);
      });
    }

    const scoresToTranslate = (composer.scores || []).filter(
      (s: any) => !s.description_en?.trim() && (s.description_es?.trim() || s.description?.trim()) && !translatedScoreDescs[s.id]
    );
    if (scoresToTranslate.length > 0) {
      Promise.all(
        scoresToTranslate.map(async (s: any) => {
          const src = (s.description_es || s.description || "").trim();
          const tr = await translateText(src);
          return [s.id, tr] as const;
        })
      ).then((entries) => {
        if (!active) return;
        const next: Record<string, string> = {};
        for (const [id, tr] of entries) {
          if (tr) next[id] = tr;
        }
        if (Object.keys(next).length > 0) {
          setTranslatedScoreDescs((prev) => ({ ...prev, ...next }));
        }
      });
    }

    return () => {
      active = false;
    };
  }, [isEn, composer.bio_en, composer.bio_es, composer.scores]);

  const composerName =
    composer.artistic_name ||
    (composer.first_name ? `${composer.first_name} ${composer.last_name || ""}`.trim() : (isEn ? "Composer" : "Compositor"));

  const bio = isEn
    ? (composer.bio_en?.trim() || translatedBioEn || composer.bio_es?.trim() || "")
    : (composer.bio_es?.trim() || composer.bio_en?.trim() || "");

  const location = composer.region || "Colombia";
  const initials = composerName
    .split(" ")
    .map((n: string) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const composerScores = composer.scores || [];

  const formatYear = (d?: string | null) => {
    if (!d) return "";
    const match = d.match(/^\d{4}/);
    return match ? match[0] : d;
  };
  const birthYear = formatYear(composer.birth_date);
  const deathYear = formatYear(composer.death_date);
  const datesSpan = birthYear
    ? `(${birthYear}${deathYear ? ` – ${deathYear}` : ""})`
    : "";

  return (
    <>
      {/* Hero Banner Compositor */}
      <section className="relative py-16 px-6 border-b border-black/5 bg-white">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center gap-8">
          <div className="w-36 h-36 md:w-44 md:h-44 rounded-full bg-[#F0F3FF] border-4 border-[#FBB03B] flex items-center justify-center text-5xl font-montserrat font-black text-[#111C2D] shadow-md shrink-0 overflow-hidden">
            {composer.photo_url ? (
              <img src={resolveMediaUrl(composer.photo_url)} alt={composerName} className="w-full h-full object-cover" />
            ) : (
              <span>{initials}</span>
            )}
          </div>
          <div>
            {composer.is_featured && (
              <div className="inline-block px-3 py-1 bg-[#FBB03B]/20 border border-[#FBB03B]/40 rounded-full text-xs text-[#111C2D] font-extrabold font-montserrat uppercase mb-3">
                {t("composers.featured_badge", "Compositor Destacado")}
              </div>
            )}
            <div className="flex flex-wrap items-baseline gap-3 mb-2">
              <h1 className="text-3xl md:text-5xl font-black font-montserrat text-[#111C2D] tracking-tight">
                {composerName}
              </h1>
              {datesSpan && (
                <span className="text-sm md:text-base font-bold text-[#4C4546] font-montserrat">
                  {datesSpan}
                </span>
              )}
            </div>
            <p className="text-sm md:text-base text-[#0071BC] font-extrabold mb-4 flex items-center gap-1">
              <span className="material-symbols-outlined text-sm">location_on</span>
              {location}
            </p>
            {bio && (
              <p className="text-[#4C4546] max-w-3xl font-normal text-sm md:text-base leading-relaxed whitespace-pre-line">
                {bio}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Partituras del Compositor */}
      <main className="flex-1 max-w-7xl mx-auto px-6 py-12 w-full">
        <h2 className="text-2xl font-black font-montserrat text-[#111C2D] mb-8 flex items-center gap-3">
          {t("composers.available_scores", "Partituras Disponibles")}
          <span className="text-xs bg-[#FBB03B]/20 text-[#111C2D] font-extrabold font-montserrat px-3 py-1 rounded-full border border-[#FBB03B]/30">
            {composerScores.length} {t("composers.works_count", "obras")}
          </span>
        </h2>

        {composerScores.length === 0 ? (
          <div className="bg-white p-12 text-center text-[#4C4546] rounded-2xl border border-black/5 shadow-xs font-montserrat font-bold">
            {t("composers.no_scores_published", "Este compositor no tiene obras publicadas actualmente.")}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {composerScores.map((score: any) => {
              const difficultyLabel = formatDifficulty(score.difficulty, isEn);
              const description = (
                isEn
                  ? score.description_en?.trim() ||
                    translatedScoreDescs[score.id] ||
                    score.description_es?.trim() ||
                    score.description?.trim() ||
                    ""
                  : score.description_es?.trim() || score.description?.trim() || ""
              ).trim();

              return (
                <div
                  key={score.id}
                  className="bg-white rounded-2xl p-6 border border-black/5 shadow-[0_10px_30px_rgba(0,0,0,0.04)] hover:shadow-lg hover:border-[#FBB03B]/50 transition flex flex-col group"
                >
                  <div className="flex justify-between items-start mb-3">
                    <span className="text-xs px-2.5 py-1 bg-[#F0F3FF] text-[#111C2D] rounded-full font-bold">
                      {difficultyLabel}
                    </span>
                    <span className="text-sm font-extrabold text-[#111C2D] font-montserrat">
                      ${Number(score.price_cop || 45000).toLocaleString("es-CO")} COP
                    </span>
                  </div>
                  <h3 className="text-lg font-bold font-montserrat text-[#111C2D] mb-1 group-hover:text-[#0071BC] transition-colors">
                    {score.title}
                  </h3>
                  {description && (
                    <p className="text-xs text-[#4C4546] mb-4 line-clamp-2 leading-relaxed">
                      {description}
                    </p>
                  )}
                  <div className="mt-auto pt-4 border-t border-black/5 flex justify-between items-center">
                    <span className="text-xs text-[#4C4546] font-medium">{score.genre || "Piano Solo"}</span>
                    <div className="flex items-center gap-2">
                      <SaveScoreButton
                        score={{
                          id: score.id,
                          slug: score.slug,
                          title: score.title,
                          composer: composerName,
                          category: score.genre || "Piano Solo",
                          level: score.difficulty || "Intermedio",
                          priceCOP: Number(score.price_cop || 45000),
                          priceUSD: Number(score.price_usd || 12),
                          description: score.description_es || score.description || "",
                        }}
                        variant="icon"
                      />
                      <Link
                        href={`/partitura/${score.slug}`}
                        className="text-xs font-extrabold px-4 py-2 bg-[#FBB03B] hover:bg-[#e09b2d] text-[#111C2D] rounded-xl transition font-montserrat flex items-center gap-1 shadow-xs"
                      >
                        {t("store.view_score", "Ver Partitura")}{" "}
                        <span className="material-symbols-outlined text-sm">arrow_forward</span>
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </>
  );
}
