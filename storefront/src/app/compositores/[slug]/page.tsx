import { notFound } from "next/navigation";
import { getComposerBySlug } from "@/lib/api-client";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import CompositorDetailClient from "@/components/CompositorDetailClient";

export const dynamic = "force-dynamic";

async function translateEsToEn(text?: string | null): Promise<string | null> {
  if (!text || !text.trim()) return null;
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=es&tl=en&dt=t&q=${encodeURIComponent(text.trim())}`;
    const res = await fetch(url, { next: { revalidate: 3600 } });
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json) && Array.isArray(json[0])) {
        return json[0].map((s: any) => s[0]).join("");
      }
    }
  } catch (_) {}
  return null;
}

export default async function CompositorDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const composer = await getComposerBySlug(slug);

  if (!composer) {
    notFound();
  }

  // Traducción automática en servidor de biografía y reseñas de partituras si faltan en inglés
  let bioEn = composer.bio_en?.trim() || null;
  if (!bioEn && composer.bio_es?.trim()) {
    bioEn = await translateEsToEn(composer.bio_es);
  }

  const enrichedScores = Array.isArray(composer.scores)
    ? await Promise.all(
        composer.scores.map(async (score: any) => {
          let descEn = score.description_en?.trim() || null;
          if (!descEn && score.description_es?.trim()) {
            descEn = await translateEsToEn(score.description_es);
          }
          return {
            ...score,
            description_en: descEn,
          };
        })
      )
    : [];

  const enrichedComposer = {
    ...composer,
    bio_en: bioEn || composer.bio_en,
    scores: enrichedScores,
  };

  return (
    <div className="min-h-screen bg-[#F9F9FF] text-[#111C2D] flex flex-col font-inter selection:bg-[#FBB03B] selection:text-[#111C2D]">
      <Header activePage="compositores" />
      <CompositorDetailClient composer={enrichedComposer} />
      <Footer />
    </div>
  );
}
