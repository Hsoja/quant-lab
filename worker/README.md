# Worker de precio en vivo — Quant Lab

Implementa `SPEC.md` sección 14. Único componente del proyecto con un backend público: recibe un
ticker, trae precio + cierres diarios de Twelve Data (respaldo: Yahoo Finance) y los entrega en
crudo — **nunca calcula nada**. El cálculo (Monte Carlo, VaR, etc.) sigue en el navegador.

## Antes de desplegar

1. Cuenta gratis en [Twelve Data](https://twelvedata.com/) (plan Basic, sin tarjeta) — crearla la
   dueña del proyecto, nunca un agente.
2. `wrangler secret put TWELVE_DATA_API_KEY` dentro de `worker/` — nunca pegar la llave en un
   archivo del repo ni en el chat.
3. Revisar `wrangler.toml`: el binding `ratelimits` (`PRICE_RATE_LIMITER`) requiere Wrangler
   4.36.0+; confirmar que sigue disponible en el plan de Cloudflare antes de depender de él — si no
   lo está, el Worker sigue funcionando (la caché por ticker es la protección principal de la
   cuota), solo pierde el límite por IP.

## Desarrollo local

```bash
cd worker
npm install          # solo instala wrangler (devDependency), el Worker no tiene dependencias
npm test             # corre las pruebas sin red (worker/test/*.test.js)
npm run dev          # wrangler dev, prueba local contra las APIs reales
```

## Endpoint

```
GET /price?ticker=AAPL
```

Respuesta (siempre 200, salvo ticker inválido o límite de tasa):

```json
{
  "ticker": "AAPL",
  "oficial": false,
  "precio": { "valor": 273.45, "moneda": "USD", "fecha": "2026-12-26", "fuente": "twelvedata" },
  "cierres_diarios": { "valores": [...], "n": 760, "fuente": "twelvedata" },
  "no_verificado": false,
  "fuentes_intentadas": ["twelvedata"],
  "generado": "2026-12-28T12:00:00.000Z"
}
```

Si ambas fuentes fallan, `precio`/`cierres_diarios` salen `null` y `no_verificado: true` — nunca un
número inventado.

## Qué falta antes de fusionar (ver SPEC.md 14.6)

- Revisión de Katherine.
- Auditoría de seguridad (skill `backend-seguro`, MODO B).
- Probar `npm run dev` contra Twelve Data y Yahoo reales, con una llave real.
- Conectar `site/monte-carlo.html` al Worker (fase siguiente, no este PR).
