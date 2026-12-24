# lpad: the EKD Digital Launchpad CLI

![Preview of lpad-cli](docs/preview.webp)

Deploy, watch and manage your Launchpad sites from the terminal. One file, no
runtime dependencies, for macOS, Linux and Windows.

![lpad doctor, deploy and env list in a terminal](docs/images/demo.svg)

<sub>Example data. Rebuild the demo with `npm run demo`.</sub>

## Install

Needs [Node.js](https://nodejs.org/) 20 or newer.

Homebrew (macOS and Linux). The second line tells Homebrew you trust this tap:

```bash
brew tap ekddigital/lpad
```

```bash
brew trust ekddigital/lpad
```

```bash
brew install ekddigital/lpad/lpad
```

macOS and Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/ekddigital/lpad-cli/main/install.sh | bash
```

Windows (PowerShell, no admin needed):

```powershell
irm https://raw.githubusercontent.com/ekddigital/lpad-cli/main/install.ps1 | iex
```

## Start

```bash
lpad login --github
```

```bash
lpad doctor
```

```bash
cd my-app && lpad link my-app
```

```bash
lpad deploy --wait
```

## Everyday commands

| Task                            | Command                                   |
| ------------------------------- | ----------------------------------------- |
| Check setup, login and project  | `lpad doctor`                             |
| Is my site up?                  | `lpad status` / `lpad open`               |
| Deploy and watch                | `lpad deploy --follow`                    |
| Read logs                       | `lpad logs --follow`                      |
| Read an app's error log         | `lpad logs --runtime --file error.log`    |
| Get variables as a `.env` file  | `lpad env pull`                           |
| Set a secret without showing it | `lpad env set API_KEY -`                  |
| Go back to an earlier release   | `lpad rollbacks list`, `lpad rollback ID` |
| See what kind of project it is  | `lpad detect`                             |
| Help for one command            | `lpad help env`                           |

`rollback` and `env export` need a newer Launchpad server than some installations
run. `lpad doctor` tells you which you have.

## Smart, and you can turn it off

- **Finds your project.** It uses the name you give, then `.lpad/manifest.json`,
  then the project built from this folder's git remote, then your linked default.
  Turn off the git match with `--no-detect` or `LPAD_NO_DETECT=1`.
- **Checks before deploying.** It warns about uncommitted or unpushed work and the
  wrong branch. Turn off with `--no-checks` or `LPAD_NO_CHECKS=1`.

## Safety

- Every deployment is a production deployment.
- In a folder that is not linked, `deploy` asks before using your linked default.
- Rollback, pause and removing a variable ask first. Scripts pass `--yes`.
- `env list` hides secrets. `env pull` writes an owner-only file, will not replace
  a different one without asking, and warns if git would commit it.
- A mistyped option stops the command instead of being ignored.

## In CI

Set `LPAD_TOKEN`, then `lpad deploy my-app --wait`. It exits non-zero unless the
deployment goes live. Tokens expire after 7 days.

## Documentation

[Installation](docs/installation.md) · [Commands](docs/commands.md) ·
[Configuration](docs/configuration.md) · [Architecture](docs/architecture.md) ·
[Development](docs/development.md)

## Licence

MIT. Built by [EKD Digital](https://ekddigital.com).
