# Command Reference

Complete reference for every `lpad` command.

---

## Auth

### `lpad login`

Authenticate with the Launchpad API and save credentials locally.

```bash
# Interactive (email + password)
lpad login --email you@example.com --password 'your-password'

# JWT token (non-interactive / CI)
lpad login --token -        # paste a token (hidden) or pipe it in
```

| Flag         | Description                             |
| ------------ | --------------------------------------- |
| `--email`    | Your account email                      |
| `--password` | Your account password (input is masked) |
| `--token`    | `-` reads the token hidden or from a pipe|
| `--api`      | Override API URL for this login only    |

> **Note:** The password prompt masks input with `*` characters. The token is stored in `~/.config/lpad/config.json` with mode `0600`.

---

### `lpad whoami`

Print the currently authenticated user.

```bash
lpad whoami
```

---

### `lpad logout`

Remove the saved token and user info from local config.

```bash
lpad logout
```

---

## Projects

### `lpad init <projectSlug>`

Initialize a project directory with a `.lpad/manifest.json` and link it to Launchpad.

```bash
lpad init towanpay
lpad init my-app --force
lpad init my-app --no-assets
```

| Flag | Description |
|------|-------------|
| `--force` | Overwrite an existing manifest |
| `--no-assets` | Omit default Assets CDN templates |

Creates:

- `.lpad/manifest.json` — slug, API URL, deploy target, assets templates, env hints
- `.lpad/README.md` — explains the convention

Also updates `linkedProject` in `~/.config/lpad/config.json`.

---

### `lpad migrate [projectSlug]`

Scaffold or refresh `.lpad/` for an **existing** Launchpad project. Idempotent merge — safe to re-run. Also runs automatically on first `lpad deploy` when `.lpad/` is absent.

```bash
lpad migrate
lpad migrate towanpay
lpad migrate --force
lpad migrate --no-assets
```

| Flag | Description |
|------|-------------|
| `--force` | Overwrite manifest fields from Launchpad |
| `--no-assets` | Omit default Assets CDN templates |

---

### `lpad projects list`

List all projects accessible to your account.

```bash
lpad projects list
```

---

### `lpad link <projectSlug>`

Link the current working directory to a project. Saves the slug to the global config and creates or updates `.lpad/manifest.json` in the project root.

```bash
lpad link my-project-slug
```

---

### `lpad unlink`

Remove the project link from the current directory's config.

```bash
lpad unlink
```

---

## Deploy

### `lpad deploy [projectSlug]`

Trigger a deployment. Without `projectSlug`, the CLI uses `.lpad/manifest.json`, then the project whose
repository is this folder's git remote, then your linked default. The same order applies to every project
command; `--no-detect` or `LPAD_NO_DETECT=1` skips the git match. When only the linked default is left,
`deploy` asks first (without a terminal it needs `--yes`).

On the **first deploy** when `.lpad/` is missing, the CLI auto-creates it from the resolved project slug (and Launchpad API when logged in).

```bash
lpad deploy
lpad deploy my-project-slug
lpad deploy --prod
lpad deploy --branch feature/new-ui
lpad deploy --region eu-west-1
lpad deploy --env API_URL=https://api.example.com --env DEBUG=1
```

| Flag              | Default     | Description                               |
| ----------------- | ----------- | ----------------------------------------- |
| `--prod`          | —           | Accepted; every CLI deploy is production  |
| `--branch`        | project's   | Git branch to deploy                      |
| `--region`        | server's    | Deployment region                         |
| `--cdn`           | `false`     | Enable CDN                                |
| `--no-ssl`        | —           | Disable SSL (not recommended)             |
| `--no-analytics`  | —           | Disable analytics                         |
| `--custom-domain` | —           | Attach a custom domain                    |
| `--env KEY=VAL`   | —           | Inline environment overrides (repeatable) |
| `--wait`          | `false`     | Wait until the deployment finishes        |
| `--follow`, `-f`  | `false`     | Stream the build log, then wait           |
| `--timeout`       | `45`        | Minutes to wait before giving up          |

With `--wait` or `--follow` the exit status is 0 only when the deployment reaches `READY`. It is 1 for
`ERROR`, `CHECKS_FAILED`, `CANCELLED`, or when the wait times out (the deployment is not cancelled).

> **Security:** `--env` values are visible in shell history. Use `lpad env set` for persistent secrets.

### `lpad push [projectSlug]`

Alias for `lpad deploy`.

---

## Deployments

### `lpad deployments list [projectSlug]`

List recent deployments for a project.

```bash
lpad deployments list
lpad deployments list my-project-slug --limit 20
lpad deployments list --production
```

| Flag           | Default | Description                      |
| -------------- | ------- | -------------------------------- |
| `--limit`      | `10`    | Number of deployments to show    |
| `--production` | `false` | Show only production deployments |

---

### `lpad deployments cancel <deploymentId> [projectSlug]`

Cancel a deployment that is still `PENDING`, `BUILDING`, or `CHECKS_RUNNING`.

```bash
lpad deployments cancel dep_abc123
lpad deployments cancel dep_abc123 my-project-slug
```

### `lpad deployments inspect <deploymentId> [projectSlug]`

Show full details for a single deployment.

```bash
lpad deployments inspect dep_abc123
lpad deployments inspect dep_abc123 my-project-slug
```

---

## Rollback

### `lpad rollbacks list [projectSlug]`

List the releases the server still keeps and can bring back without building.

### `lpad rollback <deploymentId> [projectSlug]`

Serve that earlier release again. Asks first; without a terminal it needs `--yes`. `lpad rollback` with no id
lists the choices and exits 1. Needs a newer server; `lpad doctor` says whether yours has it.

---

## Site

### `lpad status [projectSlug]`

Whether the project is active or paused, its live address, missing settings and the latest deployment.

### `lpad open [projectSlug]`

Open the live site. `--dashboard` (or `lpad open dashboard`) opens the project's dashboard page;
`--print` writes the address instead of opening it.

### `lpad pause [projectSlug]` / `lpad resume [projectSlug]`

`pause` takes the site offline and shows a maintenance page; it asks first, and needs `--yes` without a
terminal. `--message <text>` sets what visitors read. You can resume your own pause; others need a super admin.

---

## Logs

### `lpad logs [projectSlug] [deploymentId]`

Stream deployment build logs or read a deployment's PM2 runtime log snapshot.

```bash
lpad logs
lpad logs my-project-slug
lpad logs my-project-slug dep_abc123
lpad logs --follow
lpad logs -f
lpad logs mednet cmuzeea5k0evwcr8mg21nnl73 --runtime --service api --file error.log
```

| Flag              | Description                                                        |
| ----------------- | ------------------------------------------------------------------ |
| `--follow` / `-f` | Stream build logs in real time (SSE)                               |
| `--runtime`       | Read a PM2 runtime log snapshot instead of deployment build logs    |
| `--service`       | Service name for grouped deployments (for example, `api`)           |
| `--file`          | `error.log`, `out.log`, or `combined.log` (default: `combined.log`) |
| `--lines`         | Trailing lines to return, from 1 to 1000 (default: 200)             |

`--runtime` is a snapshot and cannot be combined with `--follow`. Runtime logs can contain sensitive application output; redact before sharing.
Build logs stream over HTTPS using Server-Sent Events (SSE). The connection times out after 22 minutes.

---

## Domains

### `lpad domains [projectSlug]`

List domains attached to a project.

```bash
lpad domains
lpad domains my-project-slug
```

---

## Organizations

Organizations group projects, teams, and members under a shared role hierarchy
(`OWNER` > `ADMIN` > `MAINTAINER` > `DEVELOPER` > `BILLING`/`AUDITOR` > `VIEWER`).

### `lpad org list`

List organizations you belong to.

```bash
lpad org list
```

### `lpad org create <name>`

```bash
lpad org create "Acme Inc." --slug acme --description "Acme's projects"
```

| Flag            | Description                               |
| --------------- | ------------------------------------------ |
| `--slug`        | Explicit slug (auto-generated if omitted) |
| `--description` | Optional description                      |

### `lpad org show <orgSlug>`

Print organization details and stats.

### `lpad org members list <orgSlug>`

List members and their roles.

### `lpad org members add <orgSlug> <email>`

Add an existing Launchpad user to the organization.

```bash
lpad org members add acme teammate@example.com --role DEVELOPER
```

### `lpad org members role <orgSlug> <userId|email> <role>`

Change a member's role. Cannot be used to change the owner's role.

### `lpad org members remove <orgSlug> <userId|email>`

Remove a member. Cannot be used to remove the owner.

---

## Teams

Teams live inside an organization.

### `lpad team list <orgSlug>`

### `lpad team create <orgSlug> <name>`

```bash
lpad team create acme "Platform Engineering" --slug platform
```

### `lpad team delete <orgSlug> <teamSlug>`

### `lpad team members add <orgSlug> <teamSlug> <userId|email>`

The user must already be a member of the organization.

```bash
lpad team members add acme platform usr_123 --role MAINTAINER
```

### `lpad team members remove <orgSlug> <teamSlug> <userId|email>`

---

## Issues & Pull Requests

Read-only mirror of a project's linked GitHub repository — GitHub remains the
source of truth. Requires the project to have a linked GitHub repository.

### `lpad issues sync [projectSlug]`

Fetch the latest issues and pull requests from GitHub into Launchpad.

### `lpad issues list [projectSlug]`

```bash
lpad issues list --state open
```

| Flag      | Description                              |
| --------- | ----------------------------------------- |
| `--state` | `open`, `closed`, or `all` (default `all`) |

### `lpad pr sync [projectSlug]`

Alias of `lpad issues sync` (one sync call refreshes both issues and PRs).

### `lpad pr list [projectSlug]`

```bash
lpad pr list --state open
```

---

## Workflows

A thin wrapper around the existing deploy pipeline — a workflow is "on this
trigger, deploy this project". Dispatching one calls the same deploy path as
`lpad deploy`, but records a `WorkflowRun` for traceability.

### `lpad workflow create <name> [projectSlug]`

```bash
lpad workflow create ci --branch main --on manual
```

| Flag      | Description                                          |
| --------- | ----------------------------------------------------- |
| `--branch`| Branch to deploy (default: the repository's)          |
| `--on`    | `manual`, `push`, or `pull_request` (default `manual`) |

### `lpad workflow list [projectSlug]`

### `lpad workflow dispatch <name> [projectSlug]`

Triggers a run — equivalent to `lpad run <workflow>` / `workflow_dispatch` in hub.md's vision.

### `lpad workflow runs <name> [projectSlug]`

List recent runs and their outcome.

---

## Environment Variables

### `lpad env list [projectSlug]`

List environment variables for a project.

```bash
lpad env list
lpad env list my-project-slug --environment preview
```

| Flag            | Default      | Description        |
| --------------- | ------------ | ------------------ |
| `--environment` | `production` | Target environment |
| `--show-secrets` | off         | Print secret-looking values too |

---

### `lpad env pull [projectSlug]`

Download environment variables into a local `.env` file.

```bash
lpad env pull
lpad env pull my-project-slug --environment preview --output .env.preview
```

| Flag            | Default              | Description        |
| --------------- | -------------------- | ------------------ |
| `--environment` | `production`         | Source environment |
| `--output`      | `.env.<environment>` | Output file path   |
| `--force`       | off                  | Replace a file that differs |

The file is owner-only (`0600`), and you are warned if git would commit it.

### `lpad pull [projectSlug]`

Alias for `lpad env pull`.

---

### `lpad env export [projectSlug]`

Like `env pull`, but the server builds the file and records the download. Environments:
`production` (default), `preview`, `development`. The file is written with mode `0600`
(default `.env.<environment>`); `--output -` writes to standard output.

```bash
lpad env export my-project-slug --environment preview
```

### `lpad env remove [projectSlug] <KEY>`

Delete one variable from one environment (`--environment`, default `production`; variables shared by
all environments need `--environment all`). Asks first; without a terminal it needs `--yes`.

---

### `lpad env set [projectSlug] <KEY> <VALUE>`

Set (or update) a single environment variable.

```bash
lpad env set my-project-slug API_URL https://api.example.com
lpad env set my-project-slug DB_PASSWORD s3cret --environment production --secret
lpad env set my-project-slug OFFSET -- -5     # a value starting with a dash
```

| Flag            | Default      | Description                               |
| --------------- | ------------ | ----------------------------------------- |
| `--environment` | `production` | Target environment                        |
| `--secret`      | kept, or guessed from the name | Mark the value as a secret |
| `--no-secret`   | off          | Remove the secret mark                    |

Use `-` as the value to type it hidden or pipe it in, so it stays out of shell history:

```bash
lpad env set my-project-slug API_KEY -
```

Deployments currently load only `production` variables.

---

## Config

### `lpad config get api`

Print the currently configured API URL.

```bash
lpad config get api
```

### `lpad config set api <url>`

Override the API base URL (stored in local config).

```bash
lpad config set api https://lpad.ekddigital.com
```

The URL must use HTTPS unless it is `localhost` or `127.0.0.1`.

---

## JSON output

`--json` works with `status`, `projects list`, `deployments list`, `domains`, `env list` (secret values are
`null`), `org list`, `org members list`, `team list`, `repo list`, `issues list`, `pr list`,
`workflow list`, `workflow runs` and `rollbacks list`.

## Other

### `lpad completion <zsh|bash>`

```bash
echo 'eval "$(lpad completion zsh)"'  >> ~/.zshrc    # after compinit
echo 'eval "$(lpad completion bash)"' >> ~/.bashrc
```

### `lpad update`

Check for a newer version on GitHub and print upgrade instructions.

```bash
lpad update
```

### `lpad version` / `lpad -v` / `lpad --version`

Print the current version.

```bash
lpad --version
```

### `lpad help` / `lpad --help` / `lpad -h`

Print the full command reference.

```bash
lpad --help
```

---

### `lpad detect [folder]`

Show the project type, how it runs, and its build and start commands. `--json` for scripts.

### `lpad doctor`

Checks Node.js, the config file, duplicate installations, the linked project, git state, whether Launchpad
is reachable, which newer features the server has, and whether your login works. Exits with status 1 when a check fails. It changes nothing.

### Checks before `lpad deploy`

Launchpad builds from GitHub. When the current directory is linked to the project being deployed, `lpad deploy`
warns about uncommitted files, unpushed commits and a branch other than the one that will be built, and asks
before going on. Without a terminal (CI) it only warns.

| Opt out | Effect |
|---|---|
| `--yes`, `-y` | Warn but do not ask |
| `--no-checks` or `LPAD_NO_CHECKS=1` | No checks |

`--branch` and `--region` are sent only when given, so the project's own settings apply.
