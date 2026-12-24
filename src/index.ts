import { VERSION } from "./constants";
import { parseArgs, flagMissingValue } from "./args";
import { readConfig } from "./config";
import { fail } from "./output";
import { cmdLogin } from "./commands/login";
import { cmdWhoami } from "./commands/whoami";
import { cmdLogout } from "./commands/logout";
import { cmdProjectsList } from "./commands/projects";
import { cmdInit } from "./commands/init";
import { cmdMigrate } from "./commands/migrate";
import { cmdLink, cmdUnlink } from "./commands/link";
import { cmdDeploy } from "./commands/deploy";
import {
  cmdEnvPull,
  cmdEnvSet,
  cmdEnvList,
  cmdEnvExport,
  cmdEnvRemove,
} from "./commands/env";
import { cmdOpen, cmdStatus } from "./commands/status";
import { cmdRollback, cmdRollbacksList } from "./commands/rollback";
import { cmdPause, cmdResume } from "./commands/pause";
import { cmdCompletion, COMMAND_TREE } from "./commands/completion";
import { cmdConfig } from "./commands/config-cmd";
import { cmdUpdate } from "./commands/update";
import { cmdLogs } from "./commands/logs";
import {
  cmdDeploymentsList,
  cmdDeploymentsInspect,
  cmdDeploymentsCancel,
} from "./commands/deployments";
import { cmdDomainsList } from "./commands/domains";
import {
  cmdOrgList,
  cmdOrgCreate,
  cmdOrgShow,
  cmdOrgMembersList,
  cmdOrgMembersAdd,
  cmdOrgMembersRole,
  cmdOrgMembersRemove,
} from "./commands/org";
import {
  cmdTeamList,
  cmdTeamCreate,
  cmdTeamDelete,
  cmdTeamMembersAdd,
  cmdTeamMembersRemove,
} from "./commands/team";
import {
  cmdIssuesList,
  cmdIssuesSync,
  cmdPullRequestsList,
} from "./commands/collaboration";
import { cmdRepoList, cmdRepoCreate, cmdRepoClone } from "./commands/repo";
import {
  cmdWorkflowList,
  cmdWorkflowCreate,
  cmdWorkflowDispatch,
  cmdWorkflowRuns,
} from "./commands/workflow";
import { cmdDoctor } from "./commands/doctor";
import { suggestCommand } from "./suggest";

const COMMANDS = Object.keys(COMMAND_TREE);

function helpText(): string {
  return [
    `lpad v${VERSION} — EKD Digital Launchpad CLI`,
    "",
    "Usage:",
    "  lpad <command> [args] [flags]",
    "",
    "Auth:",
    "  lpad login --email <email> --password <password>",
    "  lpad login --github",
    "  lpad login --token <jwt>",
    "  lpad whoami",
    "  lpad logout",
    "",
    "Projects:",
    "  lpad init <projectSlug> [--force] [--no-assets]",
    "  lpad migrate [projectSlug] [--force] [--no-assets]  Existing projects",
    "  lpad projects list [--json]",
    "  lpad link <projectSlug>                       Also creates .lpad/",
    "  lpad unlink",
    "",
    "  .lpad/ is created automatically by init, link, migrate, and deploy.",
    "  No manual mkdir — commit manifest.json (no secrets).",
    "",
    "Deploy:",
    "  lpad deploy [projectSlug] [--prod] [--branch main] [--region us-east-1]",
    "  lpad deploy [projectSlug] [--env KEY=VAL ...]  Inline env overrides",
    "  lpad push  [projectSlug]                       Alias of deploy",
    "  --wait waits for the result, --follow also streams the build log;",
    "  both exit non-zero unless the deployment goes live (--timeout <minutes>).",
    "  Before deploying, lpad warns about work that is not on GitHub and asks.",
    "  --yes skips the question, --no-checks (or LPAD_NO_CHECKS=1) the checks.",
    "",
    "Deployments:",
    "  lpad deployments list    [projectSlug] [--limit 10] [--production]",
    "  lpad deployments inspect <deploymentId> [projectSlug]",
    "  lpad deployments cancel  <deploymentId> [projectSlug]",
    "",
    "  lpad rollbacks list [projectSlug]",
    "  lpad rollback <deploymentId> [projectSlug]",
    "",
    "Site:",
    "  lpad status [projectSlug]",
    "  lpad open   [projectSlug] [--dashboard] [--print]",
    "  lpad pause  [projectSlug] [--message <text>] [--yes]   Takes the site offline",
    "  lpad resume [projectSlug]",
    "",
    "Logs:",
    "  lpad logs [projectSlug] [deploymentId] [--follow | -f]",
    "  lpad logs [projectSlug] [deploymentId] --runtime [--service api] [--file error.log] [--lines 200]",
    "",
    "Domains:",
    "  lpad domains [projectSlug]",
    "",
    "Organizations:",
    "  lpad org list",
    "  lpad org create <name> [--slug <slug>] [--description <text>]",
    "  lpad org show <orgSlug>",
    "  lpad org members list <orgSlug>",
    "  lpad org members add <orgSlug> <email> [--role VIEWER]",
    "  lpad org members role <orgSlug> <userId|email> <role>",
    "  lpad org members remove <orgSlug> <userId|email>",
    "",
    "Teams:",
    "  lpad team list <orgSlug>",
    "  lpad team create <orgSlug> <name> [--slug <slug>] [--description <text>]",
    "  lpad team delete <orgSlug> <teamSlug>",
    "  lpad team members add <orgSlug> <teamSlug> <userId|email> [--role MEMBER]",
    "  lpad team members remove <orgSlug> <teamSlug> <userId|email>",
    "",
    "Issues & Pull Requests (synced from GitHub):",
    "  lpad issues list [projectSlug] [--state open|closed|all]",
    "  lpad issues sync [projectSlug]",
    "  lpad pr list [projectSlug] [--state open|closed|all]",
    "  lpad pr sync [projectSlug]",
    "",
    "Self-hosted repos (new repos only — existing repos stay on GitHub):",
    "  lpad repo create <orgSlug>/<name> [--description <text>] [--public] [--branch main]",
    "  lpad repo list <orgSlug>",
    "  lpad repo clone <orgSlug>/<repoSlug> [dir]",
    "",
    "Workflows (thin wrapper around deploy):",
    "  lpad workflow list [projectSlug]",
    "  lpad workflow create <name> [projectSlug] [--branch main] [--on manual|push|pull_request]",
    "  lpad workflow dispatch <name> [projectSlug]",
    "  lpad workflow runs <name> [projectSlug]",
    "",
    "Environment:",
    "  lpad env list [projectSlug] [--environment production]",
    "  lpad env pull [projectSlug] [--environment production] [--output .env.production]",
    "  lpad env set  [projectSlug] <KEY> <VALUE> [--environment production] [--secret]",
    "  lpad env export [projectSlug] [--environment production] [--output <file>|-]",
    "  lpad env remove [projectSlug] <KEY> [--environment production] [--yes]",
    "  lpad pull [projectSlug]          Alias of env pull",
    "  Put -- before a value that starts with a dash.",
    "",
    "Config:",
    "  lpad config get api",
    "  lpad config set api <url>",
    "",
    "Other:",
    "  lpad doctor                       Check setup, login and project",
    "  lpad completion <zsh|bash>",
    "  --json on list commands and status prints JSON.",
    "  lpad update",
    "  lpad version | -v | --version",
    "  lpad help",
    "",
  ].join("\n");
}

async function main(): Promise<void> {
  const { positional, flags, env } = parseArgs(process.argv.slice(2));

  if (flags.version || positional[0] === "version") {
    console.log(`lpad v${VERSION}`);
    return;
  }

  if (flags.help || positional.length === 0 || positional[0] === "help") {
    process.stdout.write(helpText());
    return;
  }

  const [command, ...args] = positional;
  const config = readConfig();

  const missing = flagMissingValue(flags);
  if (missing) {
    fail(`--${missing} needs a value (use --${missing}=<value> if it starts with a dash).`);
  }

  try {
    switch (command) {
      case "login":
        return void (await cmdLogin(config, flags));

      case "whoami":
        return void (await cmdWhoami(config));

      case "logout":
        return void cmdLogout(config);

      case "projects":
        if (args[0] === "list") return void (await cmdProjectsList(config, flags));
        break;

      case "init":
        return void (await cmdInit(config, args[0], flags));

      case "migrate":
        return void (await cmdMigrate(config, args[0], flags));

      case "link":
        return void (await cmdLink(config, args[0]));

      case "unlink":
        return void cmdUnlink(config);

      case "deploy":
      case "push":
        return void (await cmdDeploy(config, args[0], flags, env));

      case "env":
        if (args[0] === "pull")
          return void (await cmdEnvPull(config, args[1], flags));
        if (args[0] === "set")
          return void (await cmdEnvSet(config, args.slice(1), flags));
        if (args[0] === "list")
          return void (await cmdEnvList(config, args[1], flags));
        if (args[0] === "export")
          return void (await cmdEnvExport(config, args[1], flags));
        if (args[0] === "remove")
          return void (await cmdEnvRemove(config, args.slice(1), flags));
        break;

      case "open":
        return void (await cmdOpen(config, args, flags));

      case "status":
        return void (await cmdStatus(config, args[0], flags));

      case "rollback":
        return void (await cmdRollback(config, args[0], args[1]));

      case "rollbacks":
        return void (await cmdRollbacksList(
          config,
          args[0] === "list" ? args[1] : args[0],
          flags,
        ));

      case "pause":
        return void (await cmdPause(config, args[0], flags));

      case "resume":
        return void (await cmdResume(config, args[0]));

      case "completion":
        return void cmdCompletion(args[0]);

      case "pull":
        return void (await cmdEnvPull(config, args[0], flags));

      case "logs":
        return void (await cmdLogs(config, args, flags));

      case "deployments":
        if (args[0] === "inspect")
          return void (await cmdDeploymentsInspect(config, args[1], args[2]));
        if (args[0] === "cancel")
          return void (await cmdDeploymentsCancel(config, args[1], args[2]));
        // default sub-command is "list"
        return void (await cmdDeploymentsList(
          config,
          args[0] === "list" ? args[1] : args[0],
          flags,
        ));

      case "domains":
        return void (await cmdDomainsList(config, args[0], flags));

      case "org":
        if (args[0] === "list") return void (await cmdOrgList(config, flags));
        if (args[0] === "create")
          return void (await cmdOrgCreate(config, args[1], flags));
        if (args[0] === "show") return void (await cmdOrgShow(config, args[1]));
        if (args[0] === "members") {
          if (args[1] === "list")
            return void (await cmdOrgMembersList(config, args[2], flags));
          if (args[1] === "add")
            return void (await cmdOrgMembersAdd(
              config,
              args[2],
              args[3],
              flags,
            ));
          if (args[1] === "role")
            return void (await cmdOrgMembersRole(
              config,
              args[2],
              args[3],
              args[4],
            ));
          if (args[1] === "remove")
            return void (await cmdOrgMembersRemove(config, args[2], args[3]));
        }
        break;

      case "team":
        if (args[0] === "list")
          return void (await cmdTeamList(config, args[1], flags));
        if (args[0] === "create")
          return void (await cmdTeamCreate(config, args[1], args[2], flags));
        if (args[0] === "delete")
          return void (await cmdTeamDelete(config, args[1], args[2]));
        if (args[0] === "members") {
          if (args[1] === "add")
            return void (await cmdTeamMembersAdd(
              config,
              args[2],
              args[3],
              args[4],
              flags,
            ));
          if (args[1] === "remove")
            return void (await cmdTeamMembersRemove(
              config,
              args[2],
              args[3],
              args[4],
            ));
        }
        break;

      case "issues":
        if (args[0] === "sync") return void (await cmdIssuesSync(config, args[1]));
        return void (
          await cmdIssuesList(config, args[0] === "list" ? args[1] : args[0], flags)
        );

      case "pr":
        if (args[0] === "sync") return void (await cmdIssuesSync(config, args[1]));
        return void (
          await cmdPullRequestsList(
            config,
            args[0] === "list" ? args[1] : args[0],
            flags,
          )
        );

      case "repo":
        if (args[0] === "list") return void (await cmdRepoList(config, args[1], flags));
        if (args[0] === "create")
          return void (await cmdRepoCreate(config, args[1], flags));
        if (args[0] === "clone")
          return void (await cmdRepoClone(config, args[1], args[2]));
        break;

      case "workflow":
        if (args[0] === "list") return void (await cmdWorkflowList(config, args[1], flags));
        if (args[0] === "create")
          return void (await cmdWorkflowCreate(config, args[1], args[2], flags));
        if (args[0] === "dispatch")
          return void (await cmdWorkflowDispatch(config, args[1], args[2]));
        if (args[0] === "runs")
          return void (await cmdWorkflowRuns(config, args[1], args[2], flags));
        break;

      case "config":
        return void cmdConfig(config, args);

      case "update":
        return void cmdUpdate();

      case "doctor":
        return void (await cmdDoctor(config));
    }

    const suggestion = COMMANDS.includes(command)
      ? null
      : suggestCommand(command, COMMANDS);
    fail(
      `Unknown command: ${positional.join(" ")}.${suggestion ? ` Did you mean \`lpad ${suggestion}\`?` : ""} Run \`lpad help\` for usage.`,
    );
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

main();
