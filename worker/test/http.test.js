// Se corre con: node worker/test/http.test.js
// Reemplaza fetch global temporalmente — nunca toca la red real, igual que
// tests/test_price.py reemplaza price._opener en vez de llamar a Yahoo.
"use strict";

const assert = require("node:assert/strict");
const { fetchTextWithLimits, FetchLimitError, RateLimitedError } = require("../src/http.js");

const ALLOWED = new Set(["api.example.com"]);
const originalFetch = global.fetch;

async function withFetch(impl, run) {
  global.fetch = impl;
  try {
    await run();
  } finally {
    global.fetch = originalFetch;
  }
}

async function main() {
  await withFetch(
    async () => new Response("hola"),
    async () => {
      const text = await fetchTextWithLimits("https://api.example.com/x", { allowedHosts: ALLOWED });
      assert.equal(text, "hola");
    },
  );

  await assert.rejects(
    fetchTextWithLimits("https://evil.com/x", { allowedHosts: ALLOWED }),
    FetchLimitError,
    "rechaza un host fuera de la lista antes de llamar a fetch",
  );

  await withFetch(
    async () => new Response(null, { status: 500 }),
    async () => {
      await assert.rejects(
        fetchTextWithLimits("https://api.example.com/x", { allowedHosts: ALLOWED }),
        FetchLimitError,
        "rechaza un status que no sea 2xx",
      );
    },
  );

  // Un 429 es un RateLimitedError, no un FetchLimitError genérico (QL-13):
  // quien llama debe poder distinguirlo de "este tag no existe" (404) para
  // no probar el siguiente candidato ni cachear el resultado como ausente.
  await withFetch(
    async () => new Response(null, { status: 429 }),
    async () => {
      await assert.rejects(
        fetchTextWithLimits("https://api.example.com/x", { allowedHosts: ALLOWED }),
        RateLimitedError,
        "un 429 lanza RateLimitedError",
      );
    },
  );
  assert.ok(
    new RateLimitedError("x") instanceof FetchLimitError,
    "RateLimitedError sigue siendo un FetchLimitError (código que solo conoce el tipo genérico lo sigue atrapando)",
  );

  // QL-14: con retryOn429Ms, un 429 seguido de un 200 se recupera solo, sin
  // que quien llama vea ningún error — absorbe un pico transitorio.
  await withFetch(
    (() => {
      let calls = 0;
      return async () => {
        calls += 1;
        return calls === 1 ? new Response(null, { status: 429 }) : new Response("segundo intento");
      };
    })(),
    async () => {
      const text = await fetchTextWithLimits("https://api.example.com/x", {
        allowedHosts: ALLOWED,
        retryOn429Ms: 1,
      });
      assert.equal(text, "segundo intento", "un solo reintento tras 429 recupera el dato");
    },
  );

  // Sin retryOn429Ms (el caso de /price, por ejemplo), un 429 sigue fallando
  // al primer intento: el comportamiento de quien no pide el parámetro no cambia.
  await withFetch(
    async () => new Response(null, { status: 429 }),
    async () => {
      await assert.rejects(
        fetchTextWithLimits("https://api.example.com/x", { allowedHosts: ALLOWED }),
        RateLimitedError,
        "sin retryOn429Ms, un 429 sigue sin reintentarse",
      );
    },
  );

  // Con retryOn429Ms, dos 429 seguidos (el reintento también falla) siguen
  // lanzando RateLimitedError — es un solo reintento, no un bucle.
  await withFetch(
    async () => new Response(null, { status: 429 }),
    async () => {
      await assert.rejects(
        fetchTextWithLimits("https://api.example.com/x", { allowedHosts: ALLOWED, retryOn429Ms: 1 }),
        RateLimitedError,
        "si el reintento también es 429, se propaga igual que antes",
      );
    },
  );

  // Redirección a un host fuera de la lista: nunca se sigue a ciegas.
  await withFetch(
    async (url) => {
      if (new URL(String(url)).hostname === "api.example.com") {
        return new Response(null, { status: 302, headers: { location: "https://evil.com/robado" } });
      }
      throw new Error("no debía llamarse a ningún otro host");
    },
    async () => {
      await assert.rejects(
        fetchTextWithLimits("https://api.example.com/x", { allowedHosts: ALLOWED }),
        FetchLimitError,
        "rechaza una redirección a un host no permitido",
      );
    },
  );

  // Redirección a un host permitido: sí se sigue.
  await withFetch(
    async (url) => {
      if (String(url) === "https://api.example.com/x") {
        return new Response(null, { status: 302, headers: { location: "https://api.example.com/y" } });
      }
      return new Response("destino final");
    },
    async () => {
      const text = await fetchTextWithLimits("https://api.example.com/x", { allowedHosts: ALLOWED });
      assert.equal(text, "destino final");
    },
  );

  // Respuesta más grande que el tope: se corta y se rechaza, nunca se
  // trunca en silencio.
  await withFetch(
    async () => new Response("x".repeat(3 * 1024 * 1024)),
    async () => {
      await assert.rejects(
        fetchTextWithLimits("https://api.example.com/x", { allowedHosts: ALLOWED }),
        FetchLimitError,
        "rechaza una respuesta más grande que MAX_RESPONSE_BYTES",
      );
    },
  );

  console.log("http.test.js: OK");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
