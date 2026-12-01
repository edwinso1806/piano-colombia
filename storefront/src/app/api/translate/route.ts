import { NextRequest, NextResponse } from "next/server";

const translationCache = new Map<string, { translatedText: string; detectedLang: string }>();

async function translateViaGoogle(text: string, targetLang: "es" | "en") {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0",
    },
    signal: AbortSignal.timeout(6000),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const json: any = await res.json();
  if (Array.isArray(json) && Array.isArray(json[0])) {
    const translatedText = json[0].map((s: any) => s?.[0] || "").join("").trim();
    const detectedLang = typeof json[2] === "string" ? json[2] : "auto";
    if (translatedText) {
      return { translatedText, detectedLang };
    }
  }
  return null;
}

async function translateViaMyMemory(text: string, targetLang: "es" | "en") {
  const sourceLang = targetLang === "en" ? "es" : "en";
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${sourceLang}|${targetLang}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(6000),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const json: any = await res.json();
  const translatedText = json?.responseData?.translatedText?.trim();
  if (translatedText && !translatedText.toUpperCase().includes("MYMEMORY WARNING")) {
    return { translatedText, detectedLang: sourceLang };
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawText = typeof body?.text === "string" ? body.text.trim() : "";
    const targetLang: "es" | "en" = body?.targetLang === "es" ? "es" : "en";

    if (!rawText) {
      return NextResponse.json({ translatedText: "", detectedLang: targetLang });
    }

    const cacheKey = `${targetLang}::${rawText}`;
    const cached = translationCache.get(cacheKey);
    if (cached) {
      return NextResponse.json(cached);
    }

    let result = await translateViaGoogle(rawText, targetLang).catch(() => null);
    if (!result) {
      result = await translateViaMyMemory(rawText, targetLang).catch(() => null);
    }

    if (result && result.translatedText) {
      if (translationCache.size > 1000) {
        translationCache.clear();
      }
      translationCache.set(cacheKey, result);
      return NextResponse.json(result);
    }

    return NextResponse.json({ translatedText: rawText, detectedLang: "unknown" });
  } catch (err: any) {
    console.warn("[/api/translate] Error:", err?.message);
    return NextResponse.json({ translatedText: "", error: err?.message }, { status: 200 });
  }
}
