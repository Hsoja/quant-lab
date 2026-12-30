"use strict";

/**
 * Fundamentales reales de SEC EDGAR (API XBRL estructurada) — ver SPEC.md
 * sección 14.8.
 *
 * A diferencia de Capa A (ingest/ -> extract/ -> verify/, offline, con cita
 * textual exacta del HTML del 10-K), esto corre en vivo en el Worker: solo
 * puede traer el NÚMERO ya estructurado que la propia SEC publica en su API
 * `companyconcept` (data.sec.gov), nunca la frase exacta del documento (eso
 * exige descargar y parsear el 10-K completo, inviable en el tiempo/CPU de
 * un Worker de borde). Por eso esta capa se etiqueta siempre
 * "DATOS OFICIALES SEC (XBRL) - sin cita textual" — nunca como Capa A, y
 * nunca como un ejemplo inventado: es un dato real de la SEC, solo que sin
 * la frase exacta citada.
 *
 * Funciones puras (sin `fetch`): se prueban sin red, igual que
 * price_source.js. La orquestación con red vive en index.js.
 */

const COMPANY_TICKERS_HOST = "www.sec.gov";
const DATA_SEC_HOST = "data.sec.gov";
const EDGAR_HOSTS = new Set([COMPANY_TICKERS_HOST, DATA_SEC_HOST]);

const COMPANY_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";
const COMPANY_CONCEPT_URL = (cik10, concept) =>
  `https://${DATA_SEC_HOST}/api/xbrl/companyconcept/CIK${cik10}/us-gaap/${concept}.json`;

// Candidatos en orden: se prueba el primero y, si la empresa no lo reporta
// (la API responde 404 -> sin datos, nunca un error que haya que simular),
// se prueba el siguiente. Mismo patrón que _SHARES_CANDIDATES en
// extract/facts.py: no toda empresa etiqueta su XBRL igual.
const REVENUE_CONCEPTS = [
  "Revenues",
  "RevenueFromContractWithCustomerExcludingAssessedTax",
  "RevenueFromContractWithCustomerIncludingAssessedTax",
];
const NET_INCOME_CONCEPTS = ["NetIncomeLoss"];
const OPERATING_CASH_FLOW_CONCEPTS = [
  "NetCashProvidedByUsedInOperatingActivities",
  "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
];
const RECEIVABLES_CONCEPTS = ["AccountsReceivableNetCurrent", "ReceivablesNetCurrent"];
// Liabilities (pasivos totales) es el último recurso: no es "deuda" en
// sentido estricto, pero casi toda empresa lo reporta, así que la bandera
// de deuda nunca queda "no verificada" solo por un rótulo XBRL distinto.
// El campo `concepto` de la respuesta siempre dice cuál se usó en realidad.
const DEBT_CONCEPTS = ["DebtLongtermAndShorttermCombinedAmount", "LongTermDebtNoncurrent", "Liabilities"];
const EPS_CONCEPTS = ["EarningsPerShareDiluted", "EarningsPerShareBasic"];

const FIGURE_CONCEPT_CANDIDATES = {
  revenue: REVENUE_CONCEPTS,
  net_income: NET_INCOME_CONCEPTS,
  operating_cash_flow: OPERATING_CASH_FLOW_CONCEPTS,
  receivables: RECEIVABLES_CONCEPTS,
  debt: DEBT_CONCEPTS,
  eps_diluted: EPS_CONCEPTS,
};

// Unidad esperada por cifra: la respuesta `companyconcept` de la SEC puede
// traer el mismo concepto en más de una unidad (ej. una empresa que
// restablece en otra moneda). `parseConceptEntries` solo lee esta unidad —
// nunca mezcla USD con USD/shares ni con cualquier otra bajo el mismo
// concepto (hallazgo QL-9, auditoría 2026-12-30).
const UNIT_USD = "USD";
const UNIT_USD_PER_SHARE = "USD/shares";
const FIGURE_UNITS = {
  revenue: UNIT_USD,
  net_income: UNIT_USD,
  operating_cash_flow: UNIT_USD,
  receivables: UNIT_USD,
  debt: UNIT_USD,
  eps_diluted: UNIT_USD_PER_SHARE,
};

const ANNUAL_DURATION_MIN_DAYS = 340;
const ANNUAL_DURATION_MAX_DAYS = 386;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function isFiniteNumber(n) {
  return typeof n === "number" && Number.isFinite(n);
}

/** CIK (10 dígitos, con ceros) del ticker dado, o null si no aparece en el
 * archivo de la SEC. `ticker` ya debe venir normalizado (mayúsculas). */
function parseCik(text, ticker) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  for (const entry of Object.values(data)) {
    if (entry && entry.ticker === ticker && isFiniteNumber(Number(entry.cik_str))) {
      return String(Math.trunc(Number(entry.cik_str))).padStart(10, "0");
    }
  }
  return null;
}

/** Entradas numéricas de la respuesta `companyconcept` de la SEC bajo UNA
 * sola unidad (`expectedUnit`, "USD" por defecto) — nunca se aplanan todas
 * las unidades juntas, porque una misma empresa puede reportar el mismo
 * concepto en más de una (ver FIGURE_UNITS arriba, QL-9). null si la forma
 * de la respuesta no se puede interpretar con confianza; `[]` si la unidad
 * esperada no viene en la respuesta (nunca se usa otra como reemplazo). */
function parseConceptEntries(text, expectedUnit = UNIT_USD) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return null;
  }
  if (!data || typeof data !== "object" || !data.units || typeof data.units !== "object") return null;
  const unitValues = data.units[expectedUnit];
  if (!Array.isArray(unitValues)) return [];
  const entries = [];
  for (const entry of unitValues) {
    if (!entry || typeof entry.end !== "string") continue;
    const value = Number(entry.val);
    if (!isFiniteNumber(value)) continue;
    entries.push({
      start: typeof entry.start === "string" ? entry.start : null,
      end: entry.end,
      value,
      form: typeof entry.form === "string" ? entry.form : null,
      fp: typeof entry.fp === "string" ? entry.fp : null,
      filed: typeof entry.filed === "string" ? entry.filed : null,
    });
  }
  return entries;
}

function durationDays(start, end) {
  const a = Date.parse(start);
  const b = Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / MS_PER_DAY);
}

/** Filtra a entradas de un 10-K anual (form 10-K, fp FY) de verdad anuales
 * (para conceptos de duración: ~1 año exacto; para conceptos de instante,
 * como un saldo de balance, no hay `start`, así que no aplica el filtro de
 * duración) y devuelve como máximo los 2 años fiscales más recientes y
 * distintos, más nuevo primero. [] si no hay suficientes — nunca se rellena
 * con un periodo trimestral o interpolado. */
function latestTwoAnnualValues(entries) {
  if (!Array.isArray(entries)) return [];
  const annual = entries.filter((e) => {
    if (e.form !== "10-K" || e.fp !== "FY") return false;
    if (e.start === null) return true; // concepto de instante (balance)
    const days = durationDays(e.start, e.end);
    return days !== null && days >= ANNUAL_DURATION_MIN_DAYS && days <= ANNUAL_DURATION_MAX_DAYS;
  });
  // Más reciente primero; ante empate de `end` (restatement con otro
  // `filed`), se queda con el presentado más recientemente.
  annual.sort((a, b) => {
    if (a.end !== b.end) return a.end < b.end ? 1 : -1;
    return (b.filed || "").localeCompare(a.filed || "");
  });
  const out = [];
  const seenEnds = new Set();
  for (const e of annual) {
    if (seenEnds.has(e.end)) continue;
    seenEnds.add(e.end);
    out.push({ end: e.end, value: e.value });
    if (out.length === 2) break;
  }
  return out;
}

module.exports = {
  EDGAR_HOSTS,
  COMPANY_TICKERS_URL,
  COMPANY_CONCEPT_URL,
  FIGURE_CONCEPT_CANDIDATES,
  FIGURE_UNITS,
  parseCik,
  parseConceptEntries,
  latestTwoAnnualValues,
};
