# Quant Lab

A monitor for official financial reports with **verifiable citations**. It reads a report
(currently a 10-K from SEC EDGAR), extracts structured figures, computes them in code, and cites
every claim against the originally downloaded document. An automated verifier confirms each
citation exists literally in the document; if it doesn't, the claim is discarded and marked
**"not verified"**.

**Not financial advice.** It's a research tool: it shows a thesis, the risk, and what would
invalidate it — never a buy/sell signal. Built so anyone can use it with any non-financial company
that files with the SEC (banks are out of scope: EBITDA and EV/EBITDA don't apply to them in any
meaningful way).

A map of how the pieces of this repo connect, what runs where, and how to test each one
separately: [`ARCHITECTURE.md`](ARCHITECTURE.md). Full rules and decisions live in
[`SPEC.md`](SPEC.md). The threat model for each piece lives in
[`docs/SECURITY.md`](docs/SECURITY.md). Security audit results: [`SECURITY_REPORT.md`](SECURITY_REPORT.md).

**Live demo page:** https://hsoja.github.io/quant-lab/ — a static report generated from public
data for an example company, showcasing the citation format and the "not verified" flags.

## Status

MVP complete (phases 0-6), validated live against a real 10-K: `ingest/`, `extract/`, `calc/`,
`verify/`, `llm/`, and `report/` all work end to end. Example generated from public data:
[`examples/reporte_ejemplo.md`](examples/reporte_ejemplo.md) and
[`examples/reporte_ejemplo.html`](examples/reporte_ejemplo.html).

## Install

Requires **Python 3.9 or newer** (some pinned dependency versions — `pytest`, `anyio` — don't
support 3.8 anymore; see [`requirements.txt`](requirements.txt)).

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
# .env is only needed if the program downloads from EDGAR itself (see --archivo below)
```

To run the security scanners (bandit, pip-audit, semgrep): `pip install -r requirements-dev.txt`.

## Usage

```bash
python cli.py SPGI --out-dir output
```

Downloads the most recent 10-K for the ticker, saves it with its hash, extracts and verifies the
figures, and writes `output/report.md` and `output/report.html` (a static page, no backend or
forms — see "The web page" below). `ANTHROPIC_API_KEY` in `.env` is optional; it's only needed for
the change summary in `llm/summarizer.py` (phase 5), which **never** receives the document's raw
text, only the JSON of already-verified figures (see `docs/SECURITY.md`).

A figure is shown as verified only when the quoted phrase, the number and the section heading are
found in the original document. To refresh the example page with those checks (SPGI only):

```bash
python cli.py SPGI --archivo ~/Downloads/spgi-20251231.htm --update-example && python scripts/build_page.py
```

No API key, no email and no network: download that `.htm` with your browser first, from
[the SEC filing](https://www.sec.gov/Archives/edgar/data/64040/000006404026000013/spgi-20251231.htm)
(save the original page, not the XBRL viewer). For another ticker, add `--url` with the document link.

## The web page

`report/html_report.py` generates a single self-contained HTML file (light/clean design: white
and light-blue surfaces, a single blue accent, Inter + IBM Plex Mono embedded as `data:` fonts —
see `report/assets/`) from the same data as the Markdown report. It's static on purpose: no backend,
no `<form>`, no external scripts or font hosts, and no JavaScript but the page's own single inline
`<script>`. All dynamic text goes through `html.escape` before being inserted, and it ships a strict
Content-Security-Policy (`default-src 'none'`; that one `<script>` is allowed by a SHA-256 hash of
its exact content, not `'unsafe-inline'`). The one deliberate exception is a `frame-src` rule that
lets in the TradingView price ticker (below) as a sandboxed `<iframe>`, never a `<script>` tag, so
it doesn't relax `script-src` — see `docs/SECURITY.md` for the exact sandbox flags. Reveal content
is visible by default and only pre-hides once the script confirms it
started, so a future script failure for any reason can't blank the page again. Animations respect
`prefers-reduced-motion`.

### Interactive tools (example data only)

Search, evaluator (PASA / NO PASA / INCOMPLETO: missing or example data never passes), portfolio rebalancer, red-flag review, human context, example
portfolio and decision diary. Logic lives in `report/web/logic.js` (pure, tested with Node), UI in
`report/web/app.js` / `app.css`, data in `examples/evaluator_examples.json`. Invented values are labelled
`EJEMPLO - NO VERIFICADO`; only figures confirmed against the 10-K (quote and section) are shown as Layer A. The only browser
storage is the example portfolio and the context note, saved on request and deletable.
Rebuild the page offline with `python scripts/build_page.py`.

The page also has a live TradingView price ticker — loaded as a sandboxed `<iframe>` under that
one `frame-src` CSP exception above, never a `<script>`; third party, not verified.

### Floating assistant ("Quant")

A button in the bottom-right opens a side panel (animated dot orb, suggested questions, typewriter
replies). It is **not a live chat**: there is no network, model or API key. Your question is matched
by keywords against answers written at build time from the same verified figures (`_bot_kb`), and
when nothing matches it says it has no prepared answer instead of inventing one.

### Publishing the page

The live page (`hsoja.github.io/quant-lab`) is served from the `gh-pages` branch (`index.html`).
After regenerating `examples/reporte_ejemplo.html`, copy it there as `index.html`.

That is a separate, single-page demo — not the multi-page `site/`. The full site
(`hsoja-quant-lab.pages.dev`) deploys from its own branch too, `cf-pages`, not from `main`:
see SPEC.md section 14.7 for the exact steps and why merging to `main` alone never publishes
either site.

## Running tests

```bash
pytest
```

By default no calls are made to real EDGAR (network tests are marked and skipped). To confirm real
access:

```bash
RUN_NETWORK_TESTS=1 pytest -m network
```

## Tech stack

Python · SEC EDGAR (inline XBRL) · Anthropic API (optional, phase 5 only) · pytest · bandit ·
pip-audit · semgrep · gitleaks

## License

[MIT](LICENSE)

## ML Lab module

An interactive machine learning lab for people who want to understand the models, not copy
tutorials. The UI is in Spanish. All built-in data is invented and labelled "example, not verified";
nothing here is real financial data or a recommendation.

| Page | What you can do |
| --- | --- |
| `index.html` | Start here: map of the modules. |
| `neuron.html` | Move three inputs and see one neuron decide. |
| `formulas.html` | Try nine formulas with small examples. |
| `trees.html` | One decision tree, a seeded forest and gradient boosting. |
| `playground.html` | K-Means and Isolation Forest on the example or on a local CSV you choose. |

- `frontend/`: static HTML, CSS and JavaScript. Open `frontend/index.html` in a browser: no server,
  no build, no network calls. A CSV you pick in the playground stays in the browser tab.
- `backend-python/`: the same models in Python, with their tests and their own `requirements.txt`.
  The neuron and the formula models use NumPy; trees and the playground models are plain Python so
  that Python and JavaScript give identical results.
- `docs/temario.md`: the manual (Spanish), with hand-worked examples that tests check against the code.
- `docs/decisiones.md`, `docs/verificacion.md`: decisions and sources (Spanish).
- `notebooks/`: placeholders, still empty.

Not published yet: the live demo page above is Quant Lab only.

The two test suites run separately. From the repository root, inside the virtual environment:

```bash
pip install -r requirements.txt -r backend-python/requirements.txt
pytest tests
pytest backend-python/tests
```

The JavaScript parity tests need Node.js and are skipped without it.
