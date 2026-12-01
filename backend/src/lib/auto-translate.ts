/**
 * Utilidad de traducción bidireccional automática (ES <-> EN) en el backend.
 * Detecta el idioma original (español o inglés) y genera la versión faltante
 * para que el usuario no tenga que redactar el texto dos veces.
 */
export async function translateTextBackend(
  text: string,
  targetLang: "es" | "en"
): Promise<{ translatedText: string; detectedLang: string } | null> {
  const cleaned = (text || "").trim()
  if (!cleaned) return null

  // 1. Google Translate (sl=auto)
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(cleaned)}`
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(5000),
    })
    if (res.ok) {
      const json: any = await res.json()
      if (Array.isArray(json) && Array.isArray(json[0])) {
        const translatedText = json[0].map((s: any) => s?.[0] || "").join("").trim()
        const detectedLang = typeof json[2] === "string" ? json[2] : "auto"
        if (translatedText) {
          return { translatedText, detectedLang }
        }
      }
    }
  } catch (err: any) {
    console.warn("⚠️ [auto-translate] Google Translate omitido:", err.message)
  }

  // 2. Respaldo: MyMemory API
  try {
    const sourceLang = targetLang === "en" ? "es" : "en"
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleaned)}&langpair=${sourceLang}|${targetLang}`
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (res.ok) {
      const json: any = await res.json()
      const translatedText = json?.responseData?.translatedText?.trim()
      if (translatedText && !translatedText.toUpperCase().includes("MYMEMORY WARNING")) {
        return { translatedText, detectedLang: sourceLang }
      }
    }
  } catch (err: any) {
    console.warn("⚠️ [auto-translate] MyMemory omitido:", err.message)
  }

  return null
}

/**
 * Resuelve automáticamente (es, en) a partir de un único texto redactado
 * en español o inglés (o si solo uno de los dos fue diligenciado).
 */
export async function resolveBilingualPair(
  singleText?: string | null,
  explicitEs?: string | null,
  explicitEn?: string | null
): Promise<{ es: string | null; en: string | null }> {
  const text = (singleText ?? "").trim()
  const rawEs = (explicitEs ?? "").trim()
  const rawEn = (explicitEn ?? "").trim()

  // Caso A: Se envió un único campo unificado (ej. bio única o reseña única)
  if (text || (rawEs && !rawEn) || (!rawEs && rawEn)) {
    const source = text || rawEs || rawEn
    // Intentar traducir a inglés primero y ver el idioma detectado
    const toEn = await translateTextBackend(source, "en")
    const detected = (toEn?.detectedLang || "").toLowerCase()

    if (detected.startsWith("en")) {
      // El autor escribió originalmente en inglés -> traducir a español
      const toEs = await translateTextBackend(source, "es")
      return {
        es: toEs?.translatedText || source,
        en: source,
      }
    } else {
      // El autor escribió en español (o cualquier otro idioma) -> guardar ES y traducción EN
      return {
        es: source,
        en: toEn?.translatedText || null,
      }
    }
  }

  // Caso B: Ambos vienen explícitos y distintos
  if (rawEs && rawEn) {
    return { es: rawEs, en: rawEn }
  }

  return { es: null, en: null }
}
