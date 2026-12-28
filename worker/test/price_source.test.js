// Se corre con: node worker/test/price_source.test.js
"use strict";

const assert = require("node:assert/strict");
const {
  normalizeTicker,
  parseTwelveDataQuote,
  parseTwelveDataSeries,
  parseYahooLatestPrice,
  parseYahooDailyCloses,
} = require("../src/price_source.js");

// --- normalizeTicker: mismas reglas que _TICKER_PATTERN en ingest/price.py ---
assert.equal(normalizeTicker("aapl"), "AAPL");
assert.equal(normalizeTicker("  spgi  "), "SPGI");
assert.equal(normalizeTicker("BRK.B"), "BRK.B");
assert.equal(normalizeTicker("BF-B"), "BF-B");
for (const bad of ["", "   ", "123AAPL", "AAPL; DROP TABLE", "a".repeat(11), null, undefined, "<script>"]) {
  assert.equal(normalizeTicker(bad), null, `debía rechazar ${JSON.stringify(bad)}`);
}

// --- Twelve Data /quote ---
const TD_QUOTE_OK = JSON.stringify({
  symbol: "AAPL",
  currency: "USD",
  datetime: "2026-12-26",
  close: "273.45",
});
let q = parseTwelveDataQuote(TD_QUOTE_OK);
assert.deepEqual(q, { price: 273.45, currency: "USD", asOf: "2026-12-26", source: "twelvedata" });

assert.equal(parseTwelveDataQuote("no es json"), null);
assert.equal(parseTwelveDataQuote(JSON.stringify({ status: "error", code: 400, message: "símbolo inválido" })), null);
assert.equal(parseTwelveDataQuote(JSON.stringify({ currency: "USD", datetime: "2026-12-26", close: "no-numero" })), null);
assert.equal(parseTwelveDataQuote(JSON.stringify({ currency: "USD", close: "1.0" })), null); // sin datetime

// --- Twelve Data /time_series ---
const TD_SERIES_OK = JSON.stringify({
  status: "ok",
  values: [
    { datetime: "2026-12-26", close: "3.0" },
    { datetime: "2026-12-24", close: "2.0" },
    { datetime: "2026-12-23", close: "1.0" },
  ],
});
assert.deepEqual(parseTwelveDataSeries(TD_SERIES_OK), [1.0, 2.0, 3.0]); // cronológico ascendente
assert.equal(parseTwelveDataSeries(JSON.stringify({ status: "error" })), null);
assert.equal(parseTwelveDataSeries(JSON.stringify({ values: "no es lista" })), null);
assert.deepEqual(
  parseTwelveDataSeries(JSON.stringify({ values: [{ close: "1.0" }, { close: null }, { close: "x" }] })),
  [1.0],
); // descarta valores no numéricos, nunca los rellena

// --- Yahoo (paridad con parse_latest_price / parse_daily_closes de ingest/price.py) ---
const YAHOO_CHART_OK = JSON.stringify({
  chart: {
    result: [{ meta: { currency: "USD", regularMarketTime: 1794949202, regularMarketPrice: 452.35 } }],
    error: null,
  },
});
const yp = parseYahooLatestPrice(YAHOO_CHART_OK);
assert.equal(yp.price, 452.35);
assert.equal(yp.currency, "USD");
assert.equal(yp.asOf, "2026-11-17"); // mismo timestamp que tests/test_price.py (paridad)
assert.equal(yp.source, "yahoo");

assert.equal(parseYahooLatestPrice("no es json"), null);
assert.equal(parseYahooLatestPrice(JSON.stringify({ chart: { result: [{ meta: {} }] } })), null);

const YAHOO_HISTORY_OK = JSON.stringify({
  chart: { result: [{ indicators: { quote: [{ close: [1.0, null, 2.0, 3.0] }] } }] },
});
assert.deepEqual(parseYahooDailyCloses(YAHOO_HISTORY_OK), [1.0, 2.0, 3.0]); // descarta null, no interpola
assert.equal(parseYahooDailyCloses(JSON.stringify({ chart: { result: [{}] } })), null);

console.log("price_source.test.js: OK");
