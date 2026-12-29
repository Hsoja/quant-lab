# Auditoría nocturna — 2026-12-29

Katherine pidió seguir trabajando mientras dormía, sin preguntas, con el orquestador manejando el
trabajo y **sin abrir ni fusionar ningún PR contra `main`**. Este archivo vive en la rama
`audit/2026-12-29-overnight` (empujada, no fusionada) para que lo revise al despertar. No cambia
ningún código, solo documentación y este reporte.

## Qué se hizo

1. El orquestador delegó en `reviewer` (checklist de 28 puntos + skill `auditoria-seguridad`) y en
   `tester` (solo `python3 -m unittest`, por una restricción técnica de su entorno). El `tester`
   no pudo instalar `pytest` ni usar un intérprete distinto, así que sus 19 módulos de prueba
   fallaron por `ImportError: No module named 'pytest'` — **0 pruebas reales corrieron**, no una
   prueba fallando de verdad. El orquestador reportó esto honestamente como una ambigüedad sin
   resolver (reviewer 🟡 vs. tester aparentemente 🔴) y pidió que yo (o Katherine) lo resolviera.
2. Verifiqué esa ambigüedad yo misma, sin la restricción del `tester`. La causa real: el proyecto
   nunca tuvo un `.venv` (el que pide el README), así que todo corría contra el Python 3.8.10 de
   pyenv — que además tiene un `pip` de 2021 (21.1.1) tan viejo que no ve versiones nuevas de
   PyPI. **Creé el `.venv` con Python 3.13** (homebrew, el mismo que ya se usaba toda la sesión
   para las pruebas), instalé `requirements.txt` ahí limpio, y corrí la suite real completa.
3. También aproveché para corregir un error mío de antes en esta misma sesión: había concluido
   que los pisos `pytest>=9.0.3` y `python-dotenv>=1.2.4` de `requirements.txt` "no existían en
   PyPI". Eso era falso — eran visibles con un `pip` moderno (`pytest` 9.2.0 y `python-dotenv`
   1.2.5 existen ahora mismo). El verdadero problema nunca fue el pin: fue el `pip` viejo de
   Katherine, que ya no veía el PyPI real. Se lo mencioné de pasada con "Instala python-dotenv"
   sin saber esto; con el `.venv` nuevo el problema de raíz queda resuelto para siempre, no solo
   parchado.
4. Con el entorno correcto, re-corrí todos los escáneres de la skill `auditoria-seguridad` que el
   `tester`/`reviewer` del orquestador no pudieron correr (sin Bash, o sin las herramientas
   instaladas).

## Resultados (herramienta por herramienta)

| Herramienta | Resultado |
| --- | --- |
| `pytest tests/ -q` (con `.venv`, Python 3.13) | ✅ **325 passed, 1 skipped** — suite completa, los 4 archivos que antes no corrían incluidos |
| `npm audit --audit-level=high` (worker/) | ✅ 0 vulnerabilidades |
| `npm test` (worker/) | ✅ `price_source.test.js`, `safe_url.test.js`, `http.test.js` — todos OK |
| `gitleaks git . --log-opts=--all --redact=100` | ✅ 164 commits escaneados, sin hallazgos |
| `bandit -r calc extract ingest llm report verify scripts cli.py --severity-level medium` | ✅ sin hallazgos |
| `pip-audit -r requirements.txt` | ✅ sin vulnerabilidades conocidas |
| `semgrep scan --config p/python --config p/javascript` | ✅ 219 reglas, 65 archivos, 0 hallazgos |
| `gh api .../dependabot/alerts` | ✅ única alerta (`esbuild`, PR #59) en estado `fixed`; ninguna nueva |
| ZAP contra `site/` (donde vive el Worker ahora) | ❌ **NO VERIFICADO** — `zap.yml` solo escanea `frontend/`, nunca `site/` (ver hallazgo abajo) |
| `pip install -r requirements.txt` con el `pip` viejo de pyenv 3.8.10 | ❌ fallaba (versión de Python incompatible con `pytest>=9.0.3`) — **corregido** creando `.venv` con Python 3.13 |

## Hallazgos

| ID | Severidad | Archivo | Estado |
| --- | --- | --- | --- |
| QL-5 | 🟡 Media | `.github/workflows/zap.yml` | **Corregido en esta rama** (decisión de Katherine: cerrarlo, no aceptarlo). Se agregó el job `zap-site`, mismo patrón que `zap-frontend` (misma imagen por digest, sin red), apuntando a `site/monte-carlo.html`. Pendiente de confirmar: esto agrega la *cobertura* que faltaba; el primer resultado real llega en el PR que se abra contra `main` — no se pudo correr Docker localmente para ver el informe. Katherine detectó que el paso que confirma el informe solo avisaba (`::warning`) sin fallar el job si ZAP nunca llegaba a correr; se corrigió en ambos jobs (`zap-frontend` y `zap-site`) para que ese paso sí falle (`exit 1`) cuando falta `report.json`, sin tocar el `continue-on-error` del escaneo en sí (eso sigue siendo solo para que un hallazgo real de ZAP no bloquee el merge). |
| QL-6 | 🔵 Baja | CI (ningún workflow) | **Abierto.** No hay `npm audit` en CI para `worker/`; se depende de correrlo a mano (como aquí) o de Dependabot. |
| — | — | `requirements.txt` (`pytest>=9.0.3`, `python-dotenv>=1.2.4`) | **No es un hallazgo** — descartado. Ambos pisos existen en PyPI; el problema era el entorno local, ya corregido con `.venv`. |
| — | — | `SECURITY_REPORT.md` / `docs/SECURITY.md` | **Corregido en esta rama.** Decían que el proyecto no tiene servidor desplegado; desde PR #56-58 sí lo tiene (el Worker). Ver los diffs de este commit. |
| — | — | Entorno local (`.venv` ausente) | **Corregido en esta rama** (no se commitea el `.venv` en sí — está en `.gitignore` — pero queda creado en el disco de Katherine). |

## Riesgos residuales / sin cambio

- El Worker sigue siendo el único componente MODO B del proyecto; su auditoría específica
  (ticker allowlist, lista blanca de hosts, CORS, rate limit) ya se hizo antes de publicarlo y
  sigue vigente — se re-confirmó arriba, no se repite en detalle aquí.
- `EDGAR_CONTACT`/`.env`: sigue sin existir. `scripts/precompute_examples.py` (regenerar las citas
  de SPGI/COST/AAPL/UBER) sigue bloqueado hasta que Katherine cree su propio `.env` con su
  contacto real — no se fabricó ni se intentó adivinar.

## Veredicto

🟡 **Aprobado con riesgos** — ningún hallazgo alto ni prueba fallando de verdad (la suite completa
pasa limpio); el hallazgo QL-5 (cobertura de ZAP) se cerró agregando el job `zap-site`, pendiente
solo de su primera corrida real en CI (no de una decisión de Katherine). No se abrió ni se fusionó
ningún PR contra `main`; todo este trabajo vive en la rama `audit/2026-12-29-overnight`, empujada a
GitHub para revisión, nunca fusionada.
