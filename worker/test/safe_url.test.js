// Se corre con: node worker/test/safe_url.test.js — paridad con
// tests/test_price.py y la lógica de ingest/safe_url.py.
"use strict";

const assert = require("node:assert/strict");
const { checkUrl, UrlNotAllowed } = require("../src/safe_url.js");

const ALLOWED = new Set(["api.twelvedata.com", "query1.finance.yahoo.com"]);

// No lanza para un host permitido.
checkUrl("https://api.twelvedata.com/quote?symbol=AAPL", ALLOWED);
checkUrl("https://query1.finance.yahoo.com/v8/finance/chart/AAPL", ALLOWED);

assert.throws(() => checkUrl("http://api.twelvedata.com/quote", ALLOWED), UrlNotAllowed, "rechaza http");
assert.throws(() => checkUrl("https://evil.com/", ALLOWED), UrlNotAllowed, "rechaza host fuera de la lista");
assert.throws(
  () => checkUrl("https://user:pass@api.twelvedata.com/quote", ALLOWED),
  UrlNotAllowed,
  "rechaza credenciales en la URL",
);
assert.throws(
  () => checkUrl("https://api.twelvedata.com:8443/quote", ALLOWED),
  UrlNotAllowed,
  "rechaza un puerto distinto de 443",
);
assert.throws(() => checkUrl("no es una url", ALLOWED), UrlNotAllowed, "rechaza una URL mal formada");
// Ataque típico de redirección/confusión de host: un subdominio que no está
// en la lista nunca debe pasar solo porque "contiene" el nombre permitido.
assert.throws(
  () => checkUrl("https://api.twelvedata.com.evil.com/quote", ALLOWED),
  UrlNotAllowed,
  "rechaza un host que solo imita el permitido",
);

console.log("safe_url.test.js: OK");
