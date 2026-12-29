"use strict";

/**
 * Validación de URL contra lista blanca — mismo patrón que ingest/safe_url.py.
 *
 * El Worker nunca deja que `fetch` siga una redirección por su cuenta: cada
 * llamada externa usa `redirect: "manual"` (ver price_source.js) y, si el
 * origen responde con una redirección, el destino se vuelve a validar aquí
 * antes de seguirla. Así el servidor remoto nunca elige a dónde va la
 * siguiente solicitud ni a quién le llega la llave.
 */

class UrlNotAllowed extends Error {}

function checkUrl(urlString, allowedHosts) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch (err) {
    throw new UrlNotAllowed("URL mal formada");
  }
  if (parsed.protocol !== "https:") {
    throw new UrlNotAllowed(`Esquema de URL no permitido (solo https): ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new UrlNotAllowed("URL con credenciales no permitida");
  }
  const port = parsed.port === "" ? null : parsed.port;
  if (!allowedHosts.has(parsed.hostname) || (port !== null && port !== "443")) {
    throw new UrlNotAllowed(`Dominio no permitido: ${parsed.hostname}`);
  }
}

module.exports = { UrlNotAllowed, checkUrl };
