"use strict";

/**
 * `fetch` con los mismos límites que ya exige `ingest/price.py`: solo
 * destinos en lista blanca (redirecciones incluidas, nunca se siguen a
 * ciegas), timeout y tope de tamaño de respuesta. Solo corre en el runtime
 * de Workers (usa `fetch`/`AbortController` globales) — por eso vive aparte
 * de price_source.js, que es puro y se prueba sin red.
 */

const { UrlNotAllowed, checkUrl } = require("./safe_url.js");

const REQUEST_TIMEOUT_MS = 20_000; // igual que REQUEST_TIMEOUT_SECONDS en ingest/price.py
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // igual que MAX_RESPONSE_BYTES en ingest/price.py
const MAX_REDIRECTS = 3;

class FetchLimitError extends Error {}
/** La fuente respondió 429: límite de tasa, no "este dato no existe". Quien
 * llama nunca debe tratarlo como el resto de FetchLimitError (probar el
 * siguiente candidato, cachear "no verificado") — ver QL-13. */
class RateLimitedError extends FetchLimitError {}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Descarga `url` como texto, validando lista blanca en la URL inicial y en
 * cada redirección (nunca confía en que el servidor remoto elija el
 * destino), con timeout y tope de bytes. Lanza FetchLimitError si algo no
 * cumple un límite; quien llama debe tratar eso como "no verificado",
 * nunca como una razón para inventar un valor.
 *
 * `retryOn429Ms` (opcional): si la fuente responde 429, espera ese tiempo y
 * reintenta **una sola vez** la misma URL antes de lanzar RateLimitedError —
 * para absorber un pico transitorio sin exponer el error al usuario en el
 * caso común (QL-14). No consume el presupuesto de redirecciones
 * (MAX_REDIRECTS), y sin este parámetro el comportamiento no cambia: quien
 * no lo pide (p. ej. /price) sigue fallando al primer 429, igual que antes.
 */
async function fetchTextWithLimits(url, { allowedHosts, headers = {}, retryOn429Ms = null } = {}) {
  // `allowedHosts` puede listar más de un host (Twelve Data y Yahoo
  // comparten el mismo conjunto). Si una redirección cambia de host —
  // aunque el nuevo también esté en la lista blanca — un `Authorization`
  // pensado solo para el host original nunca debe reenviarse a otro.
  const originalHost = new URL(url).hostname;
  let currentUrl = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    try {
      checkUrl(currentUrl, allowedHosts);
    } catch (err) {
      if (err instanceof UrlNotAllowed) throw new FetchLimitError(err.message);
      throw err;
    }

    const hopHeaders =
      new URL(currentUrl).hostname === originalHost ? headers : withoutAuthorization(headers);

    let response = await fetchOnce(currentUrl, hopHeaders);

    if (response.status === 429 && retryOn429Ms) {
      await sleep(retryOn429Ms);
      response = await fetchOnce(currentUrl, hopHeaders);
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new FetchLimitError("Redirección sin destino");
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (response.status === 429) {
      throw new RateLimitedError(`La fuente respondió ${response.status}`);
    }

    if (!response.ok) {
      throw new FetchLimitError(`La fuente respondió ${response.status}`);
    }

    const reader = response.body ? response.body.getReader() : null;
    if (!reader) return await response.text();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new FetchLimitError("Respuesta más grande que el tope permitido");
      }
      chunks.push(value);
    }
    return new TextDecoder("utf-8").decode(concatChunks(chunks, total));
  }
  throw new FetchLimitError("Demasiadas redirecciones");
}

async function fetchOnce(url, headers) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { headers, redirect: "manual", signal: controller.signal });
  } catch (err) {
    // No se interpola err.message: en algunos entornos de `fetch` un error
    // de red incluye la URL completa de la petición, y esta función no
    // sabe si `headers` trae una credencial (ver TWELVE_DATA_AUTH_HEADER
    // en price_source.js). Solo una categoría estable, nunca el texto
    // original del error. (err.cause?.code existe en Node/undici, pero no
    // está garantizado en el runtime real de Workers, así que no se usa.)
    const categoria = err && err.name === "AbortError" ? "timeout" : "error_de_red";
    throw new FetchLimitError(`No se pudo contactar la fuente (${categoria})`);
  } finally {
    clearTimeout(timeout);
  }
}

function withoutAuthorization(headers) {
  const copy = { ...headers };
  delete copy.Authorization;
  delete copy.authorization;
  return copy;
}

function concatChunks(chunks, total) {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

module.exports = { fetchTextWithLimits, FetchLimitError, RateLimitedError, REQUEST_TIMEOUT_MS, MAX_RESPONSE_BYTES };
