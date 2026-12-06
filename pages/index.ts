/* Keyed by page id: the key is what a link names when the page's name alone is ambiguous. */
import { sessionPage } from './session.ts';
import { workspacePage } from './workspace.ts';
import { providerAccountPage } from './provider-account.ts';
import { repositoryPage } from './repository.ts';
import type { Pages } from '../mistri-schema.d.ts';

export const pages = {
  session: sessionPage,
  workspace: workspacePage,
  'provider-account': providerAccountPage,
  repository: repositoryPage,
} satisfies Pages;
