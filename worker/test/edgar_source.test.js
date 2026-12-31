// Se corre con: node worker/test/edgar_source.test.js
"use strict";

const assert = require("node:assert/strict");
const { parseCik, parseConceptEntries, latestTwoAnnualValues, FIGURE_UNITS } = require("../src/edgar_source.js");

// --- parseCik ---
const TICKERS_JSON = JSON.stringify({
  "0": { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." },
  "1": { cik_str: 19617, ticker: "JPM", title: "JPMORGAN CHASE & CO" },
});
assert.equal(parseCik(TICKERS_JSON, "AAPL"), "0000320193");
assert.equal(parseCik(TICKERS_JSON, "JPM"), "0000019617");
assert.equal(parseCik(TICKERS_JSON, "XOM"), null, "ticker ausente no debe inventar un CIK");
assert.equal(parseCik("no es json", "AAPL"), null);
assert.equal(parseCik(JSON.stringify({ "0": { cik_str: "no-numero", ticker: "AAPL" } }), "AAPL"), null);
assert.equal(parseCik(JSON.stringify(null), "AAPL"), null);

// Ticker repetido en el archivo de la SEC (no debería pasar en los datos reales,
// pero no se elige nada "al azar": siempre gana la primera entrada, en el mismo
// orden en que la SEC publica el archivo — determinista, nunca aleatorio).
const DUPLICATE_TICKER_JSON = JSON.stringify({
  "0": { cik_str: 320193, ticker: "DUP", title: "Primera empresa" },
  "1": { cik_str: 999999, ticker: "DUP", title: "Segunda empresa, distinta" },
});
assert.equal(parseCik(DUPLICATE_TICKER_JSON, "DUP"), "0000320193");

// --- parseConceptEntries ---
const CONCEPT_OK = JSON.stringify({
  units: {
    USD: [
      { start: "2024-01-01", end: "2024-12-31", val: 100, form: "10-K", fp: "FY", filed: "2025-02-01" },
      { start: "2024-04-01", end: "2024-06-30", val: 30, form: "10-Q", fp: "Q2", filed: "2024-07-01" }, // trimestral: se descarta en latestTwoAnnualValues
      { end: "2024-12-31", val: 999, form: "10-K", fp: "FY", filed: "2025-02-01" }, // sin start: concepto de instante
    ],
  },
});
const entries = parseConceptEntries(CONCEPT_OK);
assert.equal(entries.length, 3);
assert.equal(parseConceptEntries("no es json"), null);
assert.equal(parseConceptEntries(JSON.stringify({ units: "no es objeto" })), null);
assert.equal(parseConceptEntries(JSON.stringify({})), null);
// Un valor no numérico nunca se cuela como si fuera un 0 ni se rellena.
const withBadValue = parseConceptEntries(
  JSON.stringify({ units: { USD: [{ end: "2024-12-31", val: "no-numero", form: "10-K", fp: "FY" }] } }),
);
assert.deepEqual(withBadValue, []);

// --- QL-9: nunca se mezclan unidades distintas bajo el mismo concepto ---
const MULTI_UNIT = JSON.stringify({
  units: {
    USD: [{ end: "2024-12-31", val: 100, form: "10-K", fp: "FY", filed: "2025-02-01" }],
    "USD/shares": [{ end: "2024-12-31", val: 4.5, form: "10-K", fp: "FY", filed: "2025-02-01" }],
    shares: [{ end: "2024-12-31", val: 10, form: "10-K", fp: "FY", filed: "2025-02-01" }],
  },
});
// Por defecto ("USD"), solo trae la entrada de esa unidad — nunca mezcla las otras dos.
const usdOnly = parseConceptEntries(MULTI_UNIT);
assert.equal(usdOnly.length, 1);
assert.equal(usdOnly[0].value, 100);
// Pedir "USD/shares" explícitamente (como EPS) trae esa unidad, no USD ni shares.
const perShareOnly = parseConceptEntries(MULTI_UNIT, "USD/shares");
assert.equal(perShareOnly.length, 1);
assert.equal(perShareOnly[0].value, 4.5);
// Pedir una unidad que la respuesta no trae: [] — nunca cae a otra unidad como reemplazo.
assert.deepEqual(parseConceptEntries(MULTI_UNIT, "EUR"), []);
// FIGURE_UNITS asigna "USD/shares" solo a eps_diluted; el resto pide "USD".
assert.equal(FIGURE_UNITS.eps_diluted, "USD/shares");
assert.equal(FIGURE_UNITS.debt, "USD");
assert.equal(FIGURE_UNITS.revenue, "USD");

// --- latestTwoAnnualValues: solo 10-K/FY, duración ~1 año, más reciente primero ---
const DURATION_ENTRIES = [
  { start: "2023-01-01", end: "2023-12-31", value: 100, form: "10-K", fp: "FY", filed: "2024-02-01" },
  { start: "2024-01-01", end: "2024-12-31", value: 120, form: "10-K", fp: "FY", filed: "2025-02-01" },
  { start: "2024-04-01", end: "2024-06-30", value: 31, form: "10-Q", fp: "Q2", filed: "2024-07-01" }, // trimestral
  { start: "2022-01-01", end: "2022-12-31", value: 90, form: "10-K", fp: "FY", filed: "2023-02-01" }, // tercer año: se descarta, solo se piden 2
];
assert.deepEqual(latestTwoAnnualValues(DURATION_ENTRIES), [
  { end: "2024-12-31", value: 120 },
  { end: "2023-12-31", value: 100 },
]);

// Concepto de instante (sin `start`, ej. saldo de cuentas por cobrar): no se le exige duración de 1 año.
const INSTANT_ENTRIES = [
  { start: null, end: "2024-12-31", value: 500, form: "10-K", fp: "FY", filed: "2025-02-01" },
  { start: null, end: "2023-12-31", value: 450, form: "10-K", fp: "FY", filed: "2024-02-01" },
];
assert.deepEqual(latestTwoAnnualValues(INSTANT_ENTRIES), [
  { end: "2024-12-31", value: 500 },
  { end: "2023-12-31", value: 450 },
]);

// Duplicado del mismo `end` (restatement): se queda con el `filed` más reciente, no lo cuenta dos veces.
const RESTATED = [
  { start: "2024-01-01", end: "2024-12-31", value: 120, form: "10-K", fp: "FY", filed: "2025-02-01" },
  { start: "2024-01-01", end: "2024-12-31", value: 121, form: "10-K", fp: "FY", filed: "2025-08-01" }, // restatement posterior
];
assert.deepEqual(latestTwoAnnualValues(RESTATED), [{ end: "2024-12-31", value: 121 }]);

// Ningún 10-K/FY disponible: [] — nunca se inventa ni se usa un trimestre como si fuera el año completo.
assert.deepEqual(
  latestTwoAnnualValues([{ start: "2024-04-01", end: "2024-06-30", value: 1, form: "10-Q", fp: "Q2", filed: "2024-07-01" }]),
  [],
);

// 10-K/A (enmienda): se excluye, no se mezcla con el 10-K original ni lo reemplaza.
// `form` debe ser exactamente "10-K" — "10-K/A" no entra al filtro de `===`.
const WITH_AMENDMENT = [
  { start: "2024-01-01", end: "2024-12-31", value: 100, form: "10-K", fp: "FY", filed: "2025-02-01" },
  { start: "2024-01-01", end: "2024-12-31", value: 105, form: "10-K/A", fp: "FY", filed: "2025-05-01" }, // enmienda posterior: se ignora
];
assert.deepEqual(latestTwoAnnualValues(WITH_AMENDMENT), [{ end: "2024-12-31", value: 100 }]);
// Solo hay una enmienda, sin el 10-K original: [] — nunca se usa la enmienda como si fuera el original.
assert.deepEqual(
  latestTwoAnnualValues([{ start: "2024-01-01", end: "2024-12-31", value: 105, form: "10-K/A", fp: "FY", filed: "2025-05-01" }]),
  [],
);
assert.deepEqual(latestTwoAnnualValues([]), []);
assert.deepEqual(latestTwoAnnualValues(null), []);

console.log("edgar_source.test.js: OK");
