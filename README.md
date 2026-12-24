# lpad — EKD Digital Launchpad CLI

Command-line interface for the **EKD Digital Launchpad** deployment platform.

```
lpad deploy --prod --branch main
lpad logs --follow
lpad env pull --environment production
```

## Documentation

| Doc                                            | Description                                          |
| ---------------------------------------------- | ---------------------------------------------------- |
| [docs/installation.md](docs/installation.md)   | Install on macOS, Linux, and Windows                 |
| [docs/commands.md](docs/commands.md)           | Full command reference with all flags                |
| [docs/configuration.md](docs/configuration.md) | Config file, environment variables, CI usage         |
| [docs/architecture.md](docs/architecture.md)   | Codebase structure and module design                 |
| [docs/development.md](docs/development.md)     | Local dev workflow, adding commands, release process |

---

## Something not working?

```bash
lpad doctor
```

`lpad deploy` also warns before deploying while work is uncommitted or unpushed; see
[docs/commands.md](docs/commands.md) for `--yes` and `--no-checks`.

## Quick Start

### Install

**macOS / Linux** — one-line script (no npm required):

```bash
curl -fsSL https://raw.githubusercontent.com/ekddigital/lpad-cli/main/install.sh | bash
```

**Windows** — PowerShell (no admin required):

```powershell
irm https://raw.githubusercontent.com/ekddigital/lpad-cli/main/install.ps1 | iex
```

**Any OS** — via npm:

```bash
npm install -g @ekddigital/lpad
```

Requires **Node.js ≥ 20**. See [docs/installation.md](docs/installation.md) for all options.

### Authenticate

```bash
lpad login --email you@example.com --password 'your-password'
# or via GitHub device login:
lpad login --github
# or with a token (CI-friendly):
lpad login --token <jwt>
```

### Link a project

`.lpad/` is created **automatically** — never run `mkdir .lpad` or hand-write `manifest.json` / `README.md`.

```bash
lpad projects list
lpad init my-project-slug      # register + scaffold .lpad/manifest.json
lpad link my-project-slug      # link + create/update .lpad/
lpad migrate                   # existing repos: scaffold from Launchpad
```

Each linked project gets a **`.lpad/`** directory (git-trackable metadata, no secrets).
First `lpad deploy` also bootstraps `.lpad/` when missing.
See [docs/configuration.md](docs/configuration.md#project-directory-lpad).

### Deploy

```bash
lpad deploy
lpad deploy --prod --branch main
```

### View logs

```bash
lpad logs --follow
# Read the API process error log for a grouped deployment
lpad logs mednet <deploymentId> --runtime --service api --file error.log
```

### Deploy and wait, check, roll back

```bash
lpad deploy --follow          # exits non-zero unless it goes live
lpad status && lpad open
lpad rollbacks list
lpad rollback <deploymentId>
lpad pause && lpad resume
```

Shell completion: `eval "$(lpad completion zsh)"` (or `bash`). List commands accept `--json`.

### Pull environment variables

```bash
lpad env pull --environment production --output .env.production
lpad env export                  # server-built .env, written 0600
lpad env remove OLD_KEY
```

### Organizations & teams

```bash
lpad org create "Acme Inc." --slug acme
lpad org members add acme teammate@example.com --role DEVELOPER
lpad team create acme "Platform Engineering" --slug platform
```

See [docs/commands.md](docs/commands.md#organizations) for the full reference.

### Self-hosted repos, issues/PRs, and workflows

```bash
lpad repo create acme/my-app && lpad repo clone acme/my-app
lpad issues sync && lpad issues list --state open
lpad workflow create ci --branch main && lpad workflow dispatch ci
```

See [docs/commands.md](docs/commands.md) for the full reference on each.

---

## Requirements

- Node.js ≥ 20
- HTTPS access to `https://lpad.ekddigital.com` (or your configured API URL)

---

## Development

```bash
git clone https://github.com/ekddigital/lpad-cli.git
cd lpad-cli
npm install
npm run build       # → bin/lpad.js
npm run typecheck   # tsc --noEmit
npm run dev -- --help   # run without building
```

See [docs/development.md](docs/development.md) for the full workflow.
