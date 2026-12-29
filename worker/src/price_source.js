"use strict";

/**
 * Precio y cierres diarios de un activo — fuente NO OFICIAL, ver SPEC.md 14.2.
 *
 * Dos fuentes, en orden: Twelve Data (principal, plan Basic gratis) y Yahoo
 * Finance (respaldo, el mismo endpoint ya usado en ingest/price.py). Ninguna
 * de las dos es una bolsa ni un regulador — si ambas fallan, se devuelve
 * "no verificado": nunca se inventa un precio ni se usa un valor de
 * respaldo fabricado. Estas funciones son puras (no llaman a `fetch`): solo
 * arman URLs y interpretan respuestas ya descargadas, para poder probarlas
 * sin red. La orquestación con red vive en index.js.
 */

const TICKER_PATTERN = /^[A-Z][A-Z0-9.\-]{0,9}$/;

const TWELVE_DATA_HOST = "api.twelvedata.com";
const YAHOO_HOST = "query1.finance.yahoo.com";
const ALLOWED_HOSTS = new Set([TWELVE_DATA_HOST, YAHOO_HOST]);

const YAHOO_CHART_URL = (ticker) =>
  `https://${YAHOO_HOST}/v8/finance/chart/${ticker}?interval=1d&range=5d`;
const YAHOO_HISTORY_URL = (ticker) =>
  `https://${YAHOO_HOST}/v8/finance/chart/${ticker}?interval=1d&range=3y`;
// La llave va en el encabezado Authorization (ver TWELVE_DATA_AUTH_HEADER más
// abajo), nunca en la URL: así nunca aparece en un log ni en un mensaje de
// error, ni siquiera por accidente. Twelve Data documenta este método como
// el recomendado (https://twelvedata.com/docs/introduction).
const TWELVE_DATA_QUOTE_URL = (ticker) =>
  `https://${TWELVE_DATA_HOST}/quote?symbol=${ticker}`;
// 760 ≈ 3 años de días hábiles, igual al rango que ya pide ingest/price.py a Yahoo.
const TWELVE_DATA_SERIES_URL = (ticker) =>
  `https://${TWELVE_DATA_HOST}/time_series?symbol=${ticker}&interval=1day&outputsize=760`;

// .trim() por si la llave se guardó en Cloudflare con un espacio o salto de
// línea de más (error común al pegarla) — así nunca se manda
// "Authorization: apikey tu_llave\n".
const TWELVE_DATA_AUTH_HEADER = (apiKey) => ({ Authorization: `apikey ${String(apiKey).trim()}` });

function normalizeTicker(raw) {
  const symbol = String(raw || "").trim().toUpperCase();
  return TICKER_PATTERN.test(symbol) ? symbol : null;
}

function isFiniteNumber(n) {
  return typeof n === "number" && Number.isFinite(n);
}

/** Precio de Twelve Data (/quote). null si la respuesta no se puede interpretar
 * con confianza — nunca se aproxima ni se promedia con otra cosa. */
function parseTwelveDataQuote(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  if (!data || data.status === "error" || typeof data.code === "number") return null;
  const price = Number.parseFloat(data.close);
  if (!isFiniteNumber(price) || price <= 0) return null;
  const currency = typeof data.currency === "string" && data.currency ? data.currency : "USD";
  const asOf = typeof data.datetime === "string" && data.datetime ? data.datetime : null;
  if (!asOf) return null;
  return { price, currency, asOf, source: "twelvedata" };
}

/** Cierres diarios de Twelve Data (/time_series), en orden cronológico
 * ascendente (la API los entrega del más nuevo al más viejo). */
function parseTwelveDataSeries(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  if (!data || data.status === "error" || !Array.isArray(data.values)) return null;
  const closes = [];
  for (const row of data.values) {
    const c = Number.parseFloat(row && row.close);
    if (isFiniteNumber(c) && c > 0) closes.push(c);
  }
  if (closes.length === 0) return null;
  return closes.reverse();
}

/** Mismo parseo que `parse_latest_price` de ingest/price.py, sobre la
 * respuesta cruda del endpoint de gráficas de Yahoo. */
function parseYahooLatestPrice(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  const meta = data && data.chart && data.chart.result && data.chart.result[0] && data.chart.result[0].meta;
  if (!meta) return null;
  const price = Number.parseFloat(meta.regularMarketPrice);
  if (!isFiniteNumber(price) || price <= 0) return null;
  const currency = typeof meta.currency === "string" && meta.currency ? meta.currency : "USD";
  const timestamp = Number.parseInt(meta.regularMarketTime, 10);
  if (!Number.isFinite(timestamp)) return null;
  const asOf = new Date(timestamp * 1000).toISOString().slice(0, 10);
  return { price, currency, asOf, source: "yahoo" };
}

/** Mismo parseo que `parse_daily_closes` de ingest/price.py: descarta los
 * días sin cierre (null), nunca los rellena ni los interpola. */
function parseYahooDailyCloses(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  const result = data && data.chart && data.chart.result && data.chart.result[0];
  const closes =
    result && result.indicators && result.indicators.quote && result.indicators.quote[0]
      ? result.indicators.quote[0].close
      : null;
  if (!Array.isArray(closes) || closes.length === 0) return null;
  const values = [];
  for (const c of closes) {
    if (c === null || c === undefined) continue;
    const n = Number.parseFloat(c);
    if (!isFiniteNumber(n)) return null;
    values.push(n);
  }
  return values.length > 0 ? values : null;
}

module.exports = {
  TICKER_PATTERN,
  ALLOWED_HOSTS,
  TWELVE_DATA_HOST,
  YAHOO_HOST,
  YAHOO_CHART_URL,
  YAHOO_HISTORY_URL,
  TWELVE_DATA_QUOTE_URL,
  TWELVE_DATA_SERIES_URL,
  TWELVE_DATA_AUTH_HEADER,
  normalizeTicker,
  parseTwelveDataQuote,
  parseTwelveDataSeries,
  parseYahooLatestPrice,
  parseYahooDailyCloses,
};
