# Contributing

## Setup

Python 3.9 or newer. See *Install* in the README.

```bash
pip install -r requirements-dev.txt
cp .env.example .env
```

## Checks before a pull request

```bash
pytest
pip-audit -r requirements.txt
bandit -q -r calc extract ingest llm report cli.py --severity-level medium
gitleaks git . --log-opts=--all --redact=100
```

## Workflow

1. Never commit to `main`. Create a branch: `feat/…`, `fix/…`, `docs/…`, `chore/…` or `security/…`.
2. Use [Conventional Commits](https://www.conventionalcommits.org/) in English, one logical change per commit.
3. Open a pull request explaining **what**, **why**, **how it was tested** and **risks**.
4. Merge only when CI is green and the owner approves.

## Security rules

- Never commit secrets, `.env` files, keys, databases or real personal data.
- Use your GitHub `noreply` email as commit author.
- If a secret leaks: rotate it first, then tell the owner. Do not rewrite history without approval.
- Document accepted risks and findings in `SECURITY_REPORT.md`.

## Troubleshooting

- **A network test is skipped:** expected; run `RUN_NETWORK_TESTS=1 pytest -m network`.
- **Bandit B310 in `ingest/`:** reviewed; see the suppression comments and `SECURITY_REPORT.md`.
