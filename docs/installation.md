# Installation

`lpad` requires **Node.js ≥ 20**. Use Homebrew, the one-line script or a source build. The npm package is not published yet.

---

## Homebrew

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

---

## Option 1 — One-line script (no npm needed)

The installer downloads the pre-built `bin/lpad.js` of the latest release from GitHub, checks its SHA-256 and adds it to your PATH. Nothing is installed if the check fails. No npm, no `node_modules`.

### macOS / Linux

```bash
curl -fsSL https://raw.githubusercontent.com/ekddigital/lpad-cli/main/install.sh | bash
```

What the script does:

- Downloads `bin/lpad.js` from the release tag named in the script and checks its SHA-256.
- Saves it as `~/.local/share/lpad/lpad.mjs` and links `~/.local/bin/lpad` to it (`LPAD_LIB_DIR`, `LPAD_INSTALL_DIR`).
- Appends an `export PATH` line to your shell rc file (`~/.zshrc`, `~/.bashrc`, or `~/.config/fish/config.fish`).

After install, run:

```bash
source ~/.zshrc   # or restart your terminal
lpad --help
```

**Environment variables that control the installer:**

| Variable             | Default               | Purpose                            |
| -------------------- | --------------------- | ---------------------------------- |
| `LPAD_INSTALL_DIR`   | `~/.local/bin`        | Where to place the `lpad` binary   |
| `LPAD_CLI_REPO`      | `ekddigital/lpad-cli` | Override GitHub repo (e.g. a fork) |
| `LPAD_VERSION`       | latest release        | Another tag or branch              |
| `LPAD_SHA256`        | built in              | Needed if you change either above  |
| `LPAD_NO_SHELL_HOOK` | `0`                   | Set to `1` to skip PATH injection  |

### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/ekddigital/lpad-cli/main/install.ps1 | iex
```

What the script does:

- Saves `bin/lpad.js` as `lpad.mjs` and writes an `lpad.cmd` wrapper.
- Places both in `%USERPROFILE%\.lpad\bin` (configurable via `LPAD_INSTALL_DIR`).
- Adds that directory to your user-scoped `PATH` permanently.

No administrator rights are required. Restart your terminal after install.

**Environment variables that control the installer:**

| Variable           | Default               | Purpose              |
| ------------------ | --------------------- | -------------------- |
| `LPAD_INSTALL_DIR` | `~\.lpad\bin`         | Where to install     |
| `LPAD_CLI_REPO`    | `ekddigital/lpad-cli` | Override GitHub repo |
| `LPAD_VERSION`     | latest release        | Another tag or branch |
| `LPAD_SHA256`      | built in              | Needed if you change either above |

---

## Option 2 — Build from source (development / contributors)

```bash
git clone https://github.com/ekddigital/lpad-cli.git
cd lpad-cli
npm install
npm run build
npm link          # makes `lpad` available globally on this machine
```

See [development.md](./development.md) for the full development workflow.

---

## Uninstall

### Homebrew

```bash
brew uninstall lpad
```

### Script-installed (macOS / Linux)

```bash
rm ~/.local/bin/lpad ~/.local/share/lpad/lpad.mjs
```

Then remove the PATH line from your rc file.

### Script-installed (Windows)

Delete `%USERPROFILE%\.lpad\bin` and remove it from your PATH via System Properties → Environment Variables.

### Source / npm link

```bash
npm uninstall -g @ekddigital/lpad
```
