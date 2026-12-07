/**
 * How Taksal's tests start it, written by `mistri test init`: the App from this directory, served over
 * a copy of each SQLite file its config names, so a test's writes never reach the database you develop on. A signed-in session per role is
 * `host.as(role)`; a signed-out visitor is `host.client()`; `host.seed(table, rows)` arranges rows as setup. Yours to change.
 */
import { fileURLToPath } from 'node:url';
import type { TestContext } from 'node:test';
import { createTestWorkspace, startTestApp } from '@mistriwork/mistri/testing';

/** The App's directory. */
export const directory = fileURLToPath(new URL('..', import.meta.url));

/** The mistri.json that names the App's database: MISTRI_TEST_CONFIG, else mistri.json. */
const config = process.env.MISTRI_TEST_CONFIG ?? fileURLToPath(new URL('../mistri.json', import.meta.url));

/** The App on a free port, ready to answer, and closed when the test ends. */
export async function startApp(t: TestContext) {
  const workspace = await createTestWorkspace();
  t.after(() => workspace.close());
  return startTestApp({
    workspace,
    directory,
    config: await workspace.copyConfig(config),
    timeoutMs: 90_000,
  });
}
