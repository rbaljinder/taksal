import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readdir, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { refuse } from '@mistriwork/mistri/commands';

async function resolveFolder(input: string): Promise<string> {
  const path = input === '~' ? homedir() : input.startsWith('~/') ? join(homedir(), input.slice(2)) : input;
  if (!isAbsolute(path)) refuse('Enter a full folder path or start with ~/.');
  try {
    const canonical = await realpath(path);
    if ((await stat(canonical)).isDirectory()) {
      await access(canonical, constants.R_OK | constants.X_OK);
      return canonical;
    }
  } catch {
    refuse('Cannot open this folder. Check the path and read permissions on the computer running Taksal.');
  }
  refuse('Choose a folder instead of a file.');
}

export async function listLocalFolders(input: string) {
  const path = await resolveFolder(input);
  const entries = await readdir(path, { withFileTypes: true }).catch(() => refuse('Cannot read this folder.'));
  const folders = entries.filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => e.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return { path, parent: dirname(path), folders: folders.slice(0, 200), truncated: folders.length > 200 };
}

export async function inspectLocalFolder(input: string) {
  const path = await resolveFolder(input);
  const name = basename(path);
  if (!name) refuse('Choose a project folder inside this drive.');
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[key];
  const git = async (...args: string[]) => {
    try {
      const result = await promisify(execFile)('git', args, { cwd: path, env, timeout: 5000 });
      return result.stdout.replace(/\r?\n$/, '');
    } catch {
      return null;
    }
  };
  const root = await git('rev-parse', '--show-toplevel');
  // Git operations such as staging can affect the entire checkout.
  if (root && await realpath(root) !== path) refuse(`Choose the Git root to work on this checkout: ${root}`);
  const branch = root ? await git('symbolic-ref', '--short', 'HEAD') || 'HEAD' : '';
  const slug = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'local';
  return { name, path, branch, slug };
}
