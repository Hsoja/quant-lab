"use strict";

/**
 * Worker de precio en vivo — SPEC.md sección 14.3.
 *
 * Único punto nuevo con red pública del proyecto. Reglas de oro, sin
 * excepción:
 *   1. Nunca calcula nada (ni Monte Carlo, ni VaR, ni ningún ratio): solo
 *      entrega precio y cierres diarios en crudo. El cálculo sigue en el
 *      navegador, igual que siempre.
 *   2. Dos fuentes, ambas NO OFICIALES (ver SPEC.md 14.2): Twelve Data
 *      primero, Yahoo Finance de respaldo. Si ambas fallan, responde
 *      "no verificado" — nunca inventa un precio.
 *   3. Cualquier ticker con formato válido es aceptado (Capa B, SPEC.md
 *      14.1): la seguridad no viene de una lista de activos permitidos,
 *      sino de los controles de este archivo (validación, caché, límite
 *      de tasa, timeout, tope de tamaño — ver fetchTextWithLimits en
 *      http.js).
 */

const {
  normalizeTicker,
  ALLOWED_HOSTS,
  TWELVE_DATA_QUOTE_URL,
  TWELVE_DATA_SERIES_URL,
  YAHOO_CHART_URL,
  YAHOO_HISTORY_URL,
  parseTwelveDataQuote,
  parseTwelveDataSeries,
  parseYahooLatestPrice,
  parseYahooDailyCloses,
  TWELVE_DATA_AUTH_HEADER,
} = require("./price_source.js");
const { fetchTextWithLimits, FetchLimitError } = require("./http.js");

const USER_AGENT = "QuantLab-MVP (research tool; no oficial, ver SPEC.md 14.2)";

// Únicos orígenes que pueden leer la respuesta desde el navegador (ver
// SPEC.md 14.3): no es una protección de datos sensibles, es para que otro
// sitio no consuma gratis la cuota diaria de Twelve Data de este proyecto.
const ALLOWED_ORIGINS = new Set([
  "https://hsoja.github.io",
  "https://hsoja-quant-lab.pages.dev",
  "http://localhost:8788", // `wrangler pages dev` local, para probar antes de publicar
]);

const CACHE_TTL_OK_SECONDS = 300; // 5 min: muchas visitas reales -> pocas llamadas reales
const CACHE_TTL_FAIL_SECONDS = 60; // falla corta: no reintentar en cada visita durante una caída
const RATE_LIMIT_PER_MINUTE = 30; // por IP; ver "ratelimits" en wrangler.toml

function corsHeaders(origin) {
  const headers = { Vary: "Origin" };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
  }
  return headers;
}

function jsonResponse(body, { status = 200, origin, cacheSeconds = 0 } = {}) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    ...corsHeaders(origin),
  };
  if (cacheSeconds > 0) headers["Cache-Control"] = `public, max-age=${cacheSeconds}`;
  return new Response(JSON.stringify(body), { status, headers });
}

async function fetchTwelveData(ticker, apiKey) {
  // La llave va en el encabezado, nunca en la URL (ver price_source.js) —
  // así jamás aparece en un log, en un mensaje de error ni en el historial
  // de peticiones de Cloudflare.
  const headers = { "User-Agent": USER_AGENT, ...TWELVE_DATA_AUTH_HEADER(apiKey) };
  const [quoteText, seriesText] = await Promise.all([
    fetchTextWithLimits(TWELVE_DATA_QUOTE_URL(ticker), { allowedHosts: ALLOWED_HOSTS, headers }),
    fetchTextWithLimits(TWELVE_DATA_SERIES_URL(ticker), { allowedHosts: ALLOWED_HOSTS, headers }),
  ]);
  return {
    price: parseTwelveDataQuote(quoteText),
    closes: parseTwelveDataSeries(seriesText),
  };
}

async function fetchYahoo(ticker) {
  const headers = { "User-Agent": USER_AGENT };
  const [chartText, historyText] = await Promise.all([
    fetchTextWithLimits(YAHOO_CHART_URL(ticker), { allowedHosts: ALLOWED_HOSTS, headers }),
    fetchTextWithLimits(YAHOO_HISTORY_URL(ticker), { allowedHosts: ALLOWED_HOSTS, headers }),
  ]);
  const latest = parseYahooLatestPrice(chartText);
  return {
    price: latest,
    closes: parseYahooDailyCloses(historyText),
  };
}

/** Intenta Twelve Data y, para lo que falte (precio y/o cierres por
 * separado), cae a Yahoo. Nunca mezcla un precio inventado con uno real. */
async function getPriceAndCloses(ticker, env) {
  let price = null;
  let closes = null;
  const fuentesIntentadas = [];

  // No basta con "existe": si el secret se guardó con solo espacios (""),
  // el if de abajo daría verdadero y se mandaría "Authorization: apikey "
  // vacío, gastando una llamada real contra Twelve Data que fallaría seguro.
  const apiKey = env.TWELVE_DATA_API_KEY && String(env.TWELVE_DATA_API_KEY).trim();
  if (apiKey) {
    fuentesIntentadas.push("twelvedata");
    try {
      const result = await fetchTwelveData(ticker, apiKey);
      price = result.price;
      closes = result.closes;
    } catch (err) {
      if (!(err instanceof FetchLimitError)) throw err;
    }
  }

  if (!price || !closes) {
    fuentesIntentadas.push("yahoo");
    try {
      const fallback = await fetchYahoo(ticker);
      price = price || fallback.price;
      closes = closes || fallback.closes;
    } catch (err) {
      if (!(err instanceof FetchLimitError)) throw err;
    }
  }

  return { price, closes, fuentesIntentadas };
}

async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== "GET" || url.pathname !== "/price") {
    return jsonResponse({ error: "No encontrado" }, { status: 404, origin });
  }

  const ticker = normalizeTicker(url.searchParams.get("ticker"));
  if (!ticker) {
    return jsonResponse(
      { error: "Ticker inválido: solo letras/números, 1 a 10 caracteres" },
      { status: 400, origin },
    );
  }

  // Límite de tasa por IP — control secundario (best-effort). La protección
  // principal de la cuota diaria es la caché por ticker, más abajo; ver
  // SPEC.md 14.3. Si el binding no existe (p. ej. en desarrollo local sin
  // configurarlo), se sigue sin bloquear — nunca por eso se inventa un
  // precio ni se oculta el motivo real de una falla.
  if (env.PRICE_RATE_LIMITER) {
    const ip = request.headers.get("cf-connecting-ip") || "desconocida";
    try {
      const { success } = await env.PRICE_RATE_LIMITER.limit({ key: ip });
      if (!success) {
        return jsonResponse(
          { error: "Demasiadas solicitudes, intenta de nuevo en un minuto" },
          { status: 429, origin },
        );
      }
    } catch (err) {
      // No se bloquea la solicitud por un fallo del limitador en sí.
    }
  }

  const cacheKey = new Request(`https://cache.internal/price/${ticker}`, request);
  const cache = caches.default;
  // Una falla de la Cache API (poco común) nunca debe tumbar la respuesta:
  // se trata igual que "no había nada en caché" y se sigue con la petición
  // fresca más abajo.
  let cached = null;
  try {
    cached = await cache.match(cacheKey);
  } catch (err) {
    // Solo el nombre/mensaje del error de la Cache API (nunca trae
    // encabezados ni el cuerpo de la petición) — para notar en los logs de
    // Cloudflare si la caché deja de funcionar, sin tragárselo en silencio.
    console.warn("price-worker: cache.match falló:", err && err.message);
    cached = null;
  }
  if (cached) {
    const cachedWithCors = new Response(cached.body, cached);
    for (const [k, v] of Object.entries(corsHeaders(origin))) cachedWithCors.headers.set(k, v);
    return cachedWithCors;
  }

  const { price, closes, fuentesIntentadas } = await getPriceAndCloses(ticker, env);
  const noVerificado = !price || !closes;

  const body = {
    ticker,
    oficial: false, // ninguna fuente de precio es oficial — ver SPEC.md 14.2
    precio: price ? { valor: price.price, moneda: price.currency, fecha: price.asOf, fuente: price.source } : null,
    cierres_diarios: closes ? { valores: closes, n: closes.length, fuente: price && price.source } : null,
    no_verificado: noVerificado,
    fuentes_intentadas: fuentesIntentadas,
    generado: new Date().toISOString(),
  };

  const response = jsonResponse(body, {
    origin,
    cacheSeconds: noVerificado ? CACHE_TTL_FAIL_SECONDS : CACHE_TTL_OK_SECONDS,
  });
  if (ctx && typeof ctx.waitUntil === "function") {
    // Ya se le respondió al visitante arriba; si guardar en caché falla, no
    // debe generar un rechazo de promesa sin atrapar (ni afecta lo ya
    // enviado) — solo significa que esta vez no quedó en caché.
    ctx.waitUntil(
      cache.put(cacheKey, response.clone()).catch((err) => {
        console.warn("price-worker: cache.put falló:", err && err.message);
      }),
    );
  }
  return response;
}

// Cloudflare detecta el formato "modules" por un `export` de verdad en el
// punto de entrada (`module.exports` no basta, aunque los `require()` de
// arriba sí funcionan dentro del empaquetado de Wrangler).
export default {
  fetch: handleRequest,
};
