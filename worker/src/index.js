"use strict";

/**
 * Worker de precio en vivo (SPEC.md 14.3) y de fundamentales reales de SEC
 * EDGAR (SPEC.md 14.8) — dos rutas, `GET /price` y `GET /fundamentals`.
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
const { fetchTextWithLimits, FetchLimitError, RateLimitedError } = require("./http.js");
const {
  EDGAR_HOSTS,
  COMPANY_TICKERS_URL,
  COMPANY_CONCEPT_URL,
  FIGURE_CONCEPT_CANDIDATES,
  FIGURE_UNITS,
  parseCik,
  parseConceptEntries,
  latestTwoAnnualValues,
} = require("./edgar_source.js");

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

// Fundamentales cambian con cada reporte trimestral/anual, no cada minuto:
// caché mucho más larga que la de precio reduce de verdad la carga sobre
// EDGAR. 6 h en éxito, 1 min en falla (igual criterio que precio: no
// reintentar en cada visita durante una caída real de la SEC).
const FUNDAMENTALS_CACHE_TTL_OK_SECONDS = 6 * 60 * 60;
const FUNDAMENTALS_CACHE_TTL_FAIL_SECONDS = 60;
// El archivo de tickers de la SEC (~1 MB) no cambia en el día: cachearlo
// aparte evita volver a descargarlo en cada ticker distinto que alguien
// busque.
const COMPANY_TICKERS_CACHE_TTL_SECONDS = 24 * 60 * 60;
// QL-14: un reintento corto ante un 429 de la SEC absorbe picos transitorios
// sin exponer el error al usuario en el caso común — ver retryOn429Ms en
// http.js. Nunca se aplica a /price (Twelve Data/Yahoo no piden esto).
const EDGAR_429_RETRY_DELAY_MS = 400;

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

// --- Fundamentales reales de SEC EDGAR (SPEC.md 14.8) ---------------------

// La SEC exige un User-Agent con contacto identificable. Mismo criterio que
// EDGAR_CONTACT en ingest/edgar.py: nunca hardcodeado en el código fuente
// (ni el correo personal de Katherine ni uno inventado) — se lee de
// env.EDGAR_CONTACT, una variable/secret de Cloudflare que ella misma
// configura al desplegar (`wrangler secret put EDGAR_CONTACT`, ver
// wrangler.toml). Si falta, esta ruta nunca llama a la SEC: responde
// "no verificado" en vez de inventar un contacto o fallar en silencio.
function edgarUserAgent(env) {
  const contact = env.EDGAR_CONTACT && String(env.EDGAR_CONTACT).trim();
  return contact ? `QuantLab-MVP ${contact}` : null;
}

async function fetchCompanyTickersText(ctx, headers) {
  // Cacheado aparte del resto (clave fija, no por ticker): es el mismo
  // archivo (~1 MB) para cualquier búsqueda, así que una sola descarga por
  // día alcanza para todas las empresas que se busquen ese día.
  const cacheKey = new Request("https://cache.internal/edgar/company_tickers.json");
  const cache = caches.default;
  let cached = null;
  try {
    cached = await cache.match(cacheKey);
  } catch (err) {
    console.warn("fundamentals-worker: cache.match (company_tickers) falló:", err && err.message);
  }
  if (cached) return await cached.text();

  const text = await fetchTextWithLimits(COMPANY_TICKERS_URL, {
    allowedHosts: EDGAR_HOSTS,
    headers,
    retryOn429Ms: EDGAR_429_RETRY_DELAY_MS,
  });
  if (ctx && typeof ctx.waitUntil === "function") {
    const toCache = new Response(text, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${COMPANY_TICKERS_CACHE_TTL_SECONDS}`,
      },
    });
    ctx.waitUntil(
      cache.put(cacheKey, toCache).catch((err) => {
        console.warn("fundamentals-worker: cache.put (company_tickers) falló:", err && err.message);
      }),
    );
  }
  return text;
}

/** CIK del ticker, o null si no se encontró o la fuente falló por un motivo
 * que no sea límite de tasa (ver fetchFigureForConcepts): cualquiera de los
 * dos es, para quien pregunta, "no se pudo verificar ahora mismo". Un 429 de
 * la SEC (RateLimitedError) nunca se trata así — se propaga sin cachear
 * (QL-13), nunca como "este ticker no existe". */
async function resolveCik(ticker, ctx, headers) {
  try {
    const text = await fetchCompanyTickersText(ctx, headers);
    return parseCik(text, ticker);
  } catch (err) {
    if (err instanceof RateLimitedError) throw err;
    if (err instanceof FetchLimitError) return null;
    throw err;
  }
}

/** Prueba cada tag us-gaap candidato en orden (ver FIGURE_CONCEPT_CANDIDATES
 * en edgar_source.js) y se queda con el primero que trae los 2 años
 * fiscales anuales más recientes. No distingue "la empresa no reporta este
 * tag" (404) de "la SEC no respondió esta vez por otro motivo": en ambos
 * casos se prueba el siguiente candidato, y si ninguno funciona, la cifra
 * queda null — nunca se inventa ni se rellena con 0. Un 429 (RateLimitedError)
 * es la única excepción: ahí se detiene de inmediato y se propaga, sin
 * probar los candidatos restantes — seguir probando solo agravaría el
 * límite de tasa que la SEC ya está aplicando (QL-13). */
async function fetchFigureForConcepts(cik10, candidates, expectedUnit, headers) {
  for (const concept of candidates) {
    let text;
    try {
      text = await fetchTextWithLimits(COMPANY_CONCEPT_URL(cik10, concept), {
        allowedHosts: EDGAR_HOSTS,
        headers,
        retryOn429Ms: EDGAR_429_RETRY_DELAY_MS,
      });
    } catch (err) {
      if (err instanceof RateLimitedError) throw err;
      if (err instanceof FetchLimitError) continue;
      throw err;
    }
    // Solo la unidad esperada (ver FIGURE_UNITS en edgar_source.js): nunca
    // se mezclan USD con USD/shares u otra unidad bajo el mismo concepto.
    const entries = parseConceptEntries(text, expectedUnit);
    const valores = latestTwoAnnualValues(entries);
    if (valores.length > 0) return { concepto: concept, valores };
  }
  return null;
}

async function getFundamentals(ticker, ctx, headers) {
  const cik = await resolveCik(ticker, ctx, headers);
  if (!cik) return { cik: null, figuras: {}, noVerificado: true };

  const keys = Object.keys(FIGURE_CONCEPT_CANDIDATES);
  const results = await Promise.all(
    keys.map((key) => fetchFigureForConcepts(cik, FIGURE_CONCEPT_CANDIDATES[key], FIGURE_UNITS[key], headers)),
  );
  const figuras = {};
  keys.forEach((key, i) => {
    figuras[key] = results[i];
  });
  const noVerificado = keys.every((key) => figuras[key] === null);
  return { cik, figuras, noVerificado };
}

async function handleFundamentalsRequest(ticker, request, env, ctx, origin) {
  const userAgent = edgarUserAgent(env);
  if (!userAgent) {
    // Nunca se llama a la SEC sin un contacto configurado (ver
    // edgarUserAgent arriba) — "no verificado" explícito, nunca un error
    // genérico que sugiera que el ticker es el problema.
    return jsonResponse(
      {
        ticker, cik: null, oficial: false, cita_textual: false,
        etiqueta: "DATOS OFICIALES SEC (XBRL) - sin cita textual",
        figuras: {}, no_verificado: true, fuentes_intentadas: [],
        error: "El Worker no tiene configurado el contacto que exige la SEC (env.EDGAR_CONTACT).",
        generado: new Date().toISOString(),
      },
      { origin, cacheSeconds: FUNDAMENTALS_CACHE_TTL_FAIL_SECONDS },
    );
  }

  if (env.FUNDAMENTALS_RATE_LIMITER) {
    const ip = request.headers.get("cf-connecting-ip") || "desconocida";
    try {
      const { success } = await env.FUNDAMENTALS_RATE_LIMITER.limit({ key: ip });
      if (!success) {
        return jsonResponse(
          { error: "Demasiadas solicitudes, intenta de nuevo en un minuto" },
          { status: 429, origin },
        );
      }
    } catch (err) {
      // Igual que en /price: un fallo del limitador en sí nunca bloquea la solicitud.
    }
  }

  const cacheKey = new Request(`https://cache.internal/fundamentals/${ticker}`, request);
  const cache = caches.default;
  let cached = null;
  try {
    cached = await cache.match(cacheKey);
  } catch (err) {
    console.warn("fundamentals-worker: cache.match falló:", err && err.message);
  }
  if (cached) {
    const cachedWithCors = new Response(cached.body, cached);
    for (const [k, v] of Object.entries(corsHeaders(origin))) cachedWithCors.headers.set(k, v);
    return cachedWithCors;
  }

  let fundamentals;
  try {
    fundamentals = await getFundamentals(ticker, ctx, { "User-Agent": userAgent });
  } catch (err) {
    if (!(err instanceof RateLimitedError)) throw err;
    // QL-13: un 429 de la SEC es transitorio, nunca "este dato no existe" —
    // se responde 503 sin cachear (jsonResponse no cachea sin cacheSeconds),
    // para que la próxima solicitud vuelva a intentarlo, no repita el mismo
    // "no verificado" guardado durante un minuto.
    // QL-14: esto es después de que el reintento corto (EDGAR_429_RETRY_DELAY_MS,
    // ver http.js) ya falló también — sin ticker ni IP, para ver en Cloudflare
    // Logs si la SEC empieza a limitar seguido.
    console.info(JSON.stringify({ event: "edgar_rate_limited", status: 503 }));
    return jsonResponse(
      {
        error: "La SEC está limitando las solicitudes ahora mismo; intenta de nuevo en un momento.",
        retryable: true,
      },
      { status: 503, origin },
    );
  }
  const { cik, figuras, noVerificado } = fundamentals;
  const body = {
    ticker,
    cik,
    oficial: !noVerificado, // dato real de la SEC solo cuando sí se pudo verificar...
    cita_textual: false, // ...pero sin la frase exacta citada del 10-K (ver edgar_source.js)
    etiqueta: "DATOS OFICIALES SEC (XBRL) - sin cita textual",
    figuras,
    no_verificado: noVerificado,
    fuentes_intentadas: ["edgar"],
    generado: new Date().toISOString(),
  };

  const response = jsonResponse(body, {
    origin,
    cacheSeconds: noVerificado ? FUNDAMENTALS_CACHE_TTL_FAIL_SECONDS : FUNDAMENTALS_CACHE_TTL_OK_SECONDS,
  });
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(
      cache.put(cacheKey, response.clone()).catch((err) => {
        console.warn("fundamentals-worker: cache.put falló:", err && err.message);
      }),
    );
  }
  return response;
}

async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== "GET" || (url.pathname !== "/price" && url.pathname !== "/fundamentals")) {
    return jsonResponse({ error: "No encontrado" }, { status: 404, origin });
  }

  const ticker = normalizeTicker(url.searchParams.get("ticker"));
  if (!ticker) {
    return jsonResponse(
      { error: "Ticker inválido: solo letras/números, 1 a 10 caracteres" },
      { status: 400, origin },
    );
  }

  if (url.pathname === "/fundamentals") {
    return handleFundamentalsRequest(ticker, request, env, ctx, origin);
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
