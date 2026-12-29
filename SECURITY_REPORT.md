# Seguridad de Quant Lab

Sitio estático de práctica, sin cuentas y sin datos de usuarios. Desde 2026-12 incluye un único
componente con servidor: un Worker de Cloudflare que sirve precios en vivo para `monte-carlo.html`,
sin autenticación ni datos de usuarios (ver `docs/SECURITY.md` y `worker/README.md`).

## Qué se revisa antes de publicar

- Pruebas automáticas.
- Análisis de código (CodeQL, semgrep, bandit).
- Búsqueda de secretos (gitleaks).
- Revisión de dependencias (pip-audit).
- Análisis pasivo de la página (OWASP ZAP).

Ninguna revisión garantiza que no existan fallos. Un resumen fechado de cada auditoría (resultado
por herramienta, hallazgos y su estado — nunca secretos, rutas internas ni evidencia explotable)
se publica en `docs/` (ver `docs/auditoria-2026-12-29-nocturna.md`); el registro interno completo
vive en la bitácora de seguridad del proyecto.

## Si encuentras un problema

No publiques los detalles en un issue. Contacta primero a la dueña del repositorio desde su perfil de GitHub.
