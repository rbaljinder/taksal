<!-- mistri:skill:start (written by mistri agent init; edits inside are replaced) -->
## mistri

This project builds a mistri App. Before creating or changing it (its pages,
forms, access, sign-in or tenancy), load the mistri skill and follow its loop:
`.claude/skills/mistri/SKILL.md` or `.agents/skills/mistri/SKILL.md`.

Where things live:
- Runtime: Node.js 24+ (`node:sqlite`, native TypeScript stripping).
- `app.ts` and its modules: the App, from `@mistriwork/mistri/app`, typed `satisfies App`.
- `mistri-schema.d.ts`: generated from the database by `check`; never edit it.
- `commands.ts`, `--jobs`, `--policy` modules: server-only (`@mistriwork/mistri/commands`, `@mistriwork/mistri/policy`);
  `commands.ts` ends `export default defineCommands({ … })`, every command by its id.
- `package.json`: `"type": "module"`, and TypeScript 7 or later (`npm i -D typescript`).
- Free-form pages (`pages/*.page.tsx`) and custom components are compiled with rolldown: `npm i -D rolldown @types/react` before the first `check`.
- `mistri.json`: connections, credentials as `${VARIABLE}` references.
- Keys: `npx @mistriwork/mistri docs app-dsl`; blocks by intent: `npx @mistriwork/mistri docs choose`;
  sample Apps: `npx @mistriwork/mistri docs examples`; every topic: `npx @mistriwork/mistri docs`.

Commands, and when:
- `npx @mistriwork/mistri schema --brief`: orient; one line per table.
- `npx tsc --noEmit` then `npx @mistriwork/mistri check --app . --brief`: after every edit, until it exits 0.
- `npx @mistriwork/mistri explain <code>`: a check code or runtime refusal code you do not know.
- `npm i -D playwright && npx playwright install --only-shell chromium`: once, before the first `shot`.
- `npx @mistriwork/mistri shot --app . <route> --text`: verify what a page shows (`--both` for layout).
- `shot` runs against a throwaway copy of SQLite by default (`--live` writes to the live file).
- `migrate diff` after the first migration downloads Atlas (about 40 MB); in a sandbox with no network, set `MISTRI_ATLAS=<path to Atlas v1.3.0>` or write the migration by hand.
- `npx @mistriwork/mistri migrate stores up --app .`: once commands exist, server stopped; creates their journal and event store.
- Upgrading mistri: update `@mistriwork/mistri`, then `npx @mistriwork/mistri upgrade`, `npx @mistriwork/mistri agent init`, and `npx @mistriwork/mistri check --app . --brief`.

Rules:
- Import only the package's entry points, `@mistriwork/mistri/app`, `@mistriwork/mistri/page`, `@mistriwork/mistri/ui`, `@mistriwork/mistri/ui/testing`, `@mistriwork/mistri/behaviors` (Preview), `@mistriwork/mistri/primitives` (Preview), `@mistriwork/mistri/charts` (Preview), `@mistriwork/mistri/views` (Preview), `@mistriwork/mistri/commands`, `@mistriwork/mistri/policy`, `@mistriwork/mistri/jobs`, `@mistriwork/mistri/workflows`, `@mistriwork/mistri/agents` (Preview), `@mistriwork/mistri/mcp`, `@mistriwork/mistri/handler`, `@mistriwork/mistri/testing`, `@mistriwork/mistri/maintenance`, `@mistriwork/mistri/openfeature` (Preview), `@mistriwork/mistri/integration`, `@mistriwork/mistri/search`, `@mistriwork/mistri/react`, `@mistriwork/mistri/react/next`, `@mistriwork/mistri/react/react-router`, `@mistriwork/mistri/react/tanstack-router`, `@mistriwork/mistri/react/headless`; never mistri's `src/`.
- Change the schema by migration (`npx @mistriwork/mistri migrate new <name> --app .`), never by hand.
- Hiding is not protecting: `hidden`, `fields`, grants and row policies are; `show` and `when` are not.
- Writes need `"writable": true` on the connection and `access: 'write'` on the resource.
- Never write to, reseed or migrate an existing database without asking.
- Report the commands you ran and their exit codes; never claim a check you did not run.
<!-- mistri:skill:end -->
