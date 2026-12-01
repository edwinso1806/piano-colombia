const clientCache = new Map<string, string>();
const inFlight = new Map<string, Promise<string | null>>();

/**
 * Traduce texto dinámicamente en el servidor de Next.js (/api/translate)
 * evitando bloqueos CORS en producción y soportando ES -> EN y EN -> ES.
 */
export async function translateDynamic(
  text: string,
  targetLang: "es" | "en"
): Promise<string | null> {
  const cleaned = (text || "").trim();
  if (!cleaned) return null;

  const key = `${targetLang}::${cleaned}`;
  if (clientCache.has(key)) {
    return clientCache.get(key) || null;
  }

  const pending = inFlight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: cleaned, targetLang }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const translated = typeof data?.translatedText === "string" ? data.translatedText.trim() : "";
      if (translated) {
        clientCache.set(key, translated);
        return translated;
      }
      return null;
    } catch (_) {
      return null;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}
