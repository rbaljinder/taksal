/**
 * Taksal 1.4.0 end-to-end HTTP journeys over a live Mistri 1.4.0 server
 * (`auth: { mode: 'local', defaultRole: 'owner' }`, two-phase `prepare()` -> `handle()`,
 * native `{ pause }` + `resumeAgentTurn`, Race winner selection, and inline diff comments).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertApplied } from '@mistriwork/mistri/testing';
import { startApp } from './start.ts';

test('local-first zero-sign-in navigation opens workbench home and all views', async (t) => {
  const host = await startApp(t);
  const client = host.client();

  const { home, nav } = await client.views();
  assert.equal(home, 'workbench');

  for (const view of new Set([...(home ? [home] : []), ...nav])) {
    const page = await client.open(view);
    assert.ok(page.ok, `View ${view} failed to open: ${page.ok ? '' : page.message}`);
  }
});

test('two-phase commands: switchModel, steerSession, pickRaceWinner, and addDiffComment', async (t) => {
  const host = await startApp(t);
  const client = host.client();

  const sessions = await client.rows('session', { limit: 10 });
  assert.ok(sessions.ok && sessions.value.length > 0);
  const idleSession =
    sessions.value.find((s) => s.status === 'idle' || s.status === 'running') ?? sessions.value[0]!;
  const sessionKey = await client.key('session', idleSession);

  assertApplied(
    await client.command('switchModel', sessionKey, {
      permission_mode: 'ask',
      runtime_kind: 'native',
    }),
    t,
  );

  assertApplied(
    await client.command('steerSession', sessionKey, {
      directive: 'Keep all diffs minimal and include unit test coverage.',
    }),
    t,
  );

  const workspaces = await client.rows('workspace', { limit: 10 });
  assert.ok(workspaces.ok && workspaces.value.length > 0);
  const ws = workspaces.value[0]!;
  const wsKey = await client.key('workspace', ws);

  assertApplied(await client.command('pickRaceWinner', wsKey, {}), t);

  assertApplied(
    await client.command('addDiffComment', wsKey, {
      file_path: 'server/worktree.ts',
      line_number: 42,
      body: 'Verify edge case when branch contains slashes.',
      session_id: Number(idleSession.id),
      dispatch_immediately: true,
    }),
    t,
  );
});

test('full two-phase sendPrompt -> native { pause } checkpoint -> approveRequest -> resumeAgentTurn', async (t) => {
  const host = await startApp(t);
  const client = host.client();

  // 1. Provision a real isolated worktree via two-phase createWorkspace.
  const repos = await client.rows('repository', { limit: 1 });
  assert.ok(repos.ok && repos.value.length > 0);
  const repoKey = await client.key('repository', repos.value[0]!);

  const branchName = `feat/journey-${Date.now().toString(36)}`;
  const createdWs = await client.command('createWorkspace', repoKey, {
    name: 'Journey Pause Resume',
    branch: branchName,
  });
  assertApplied(createdWs, t);

  const workspaces = await client.rows('workspace', { where: `branch = "${branchName}"`, limit: 5 });
  assert.ok(workspaces.ok && workspaces.value.length === 1, 'Expected newly created workspace row');
  const ws = workspaces.value[0]!;
  const wsKey = await client.key('workspace', ws);

  try {
    // 2. Start an Ask-mode coding session on that worktree.
    const started = await client.command('startSession', wsKey, {
      title: 'Pause & resume integration turn',
      agent_role: 'lead',
      runtime_kind: 'native',
      permission_mode: 'ask',
    });
    assertApplied(started, t);

    const sessions = await client.rows('session', { where: `workspace_id = ${ws.id}`, limit: 5 });
    assert.ok(sessions.ok && sessions.value.length >= 1, 'Expected newly started session row');
    const sess = sessions.value[0]!;
    const sessKey = await client.key('session', sess);

    // 3. Send a mutating prompt under Ask mode -> triggers native Mistri 1.4.0 `{ pause }`.
    const promptRes = await client.command('sendPrompt', sessKey, {
      prompt: 'Create src/journey_check.ts with a constant export',
    });
    assertApplied(promptRes, t);

    const pausedSessionRows = await client.rows('session', { where: `id = ${sess.id}`, limit: 1 });
    assert.ok(pausedSessionRows.ok && pausedSessionRows.value.length === 1);
    assert.equal(pausedSessionRows.value[0]!.status, 'awaiting_approval');
    assert.ok(pausedSessionRows.value[0]!.checkpoint_json, 'Expected serialized AgentTurnCheckpoint stored on session');

    const approvals = await client.rows('approval', {
      where: `session_id = ${sess.id} and status = pending`,
      limit: 5,
    });
    assert.ok(approvals.ok && approvals.value.length >= 1, 'Expected pending approval created from native pause');
    const approvalKey = await client.key('approval', approvals.value[0]!);

    // 4. Approve the paused tool call with always_allow -> resumes via resumeAgentTurn & promotes session to auto!
    const approveRes = await client.command('approveRequest', approvalKey, {
      decision_note: 'Approved in integration journey',
      always_allow: true,
    });
    assertApplied(approveRes, t);

    const resumedSessionRows = await client.rows('session', { where: `id = ${sess.id}`, limit: 1 });
    assert.ok(resumedSessionRows.ok && resumedSessionRows.value.length === 1);
    assert.equal(resumedSessionRows.value[0]!.status, 'idle');
    assert.equal(resumedSessionRows.value[0]!.permission_mode, 'auto');

    // 5. Read the newly created file via readWorktreeFile, edit & save via saveWorktreeFile, and run terminal command!
    const readRes = await client.command('readWorktreeFile', wsKey, { file_path: 'src/journey_check.ts' });
    assertApplied(readRes, t);
    const readOut = (readRes.value as { result?: { path?: string; content?: string; files?: string[] } }).result;
    assert.equal(readOut?.path, 'src/journey_check.ts');
    assert.match(readOut?.content ?? '', /Generated by Taksal/);

    const saveRes = await client.command('saveWorktreeFile', wsKey, {
      file_path: 'src/journey_check.ts',
      content: `${readOut?.content ?? ''}\nexport const editedInIde = true;\n`,
    });
    assertApplied(saveRes, t);

    const termRes = await client.command('runTerminalCommand', wsKey, {
      command: 'git status --short',
      session_id: Number(sess.id),
    });
    assertApplied(termRes, t);

    const updatedWsRows = await client.rows('workspace', { where: `id = ${ws.id}`, limit: 1 });
    assert.ok(updatedWsRows.ok && updatedWsRows.value.length === 1);
    assert.ok(Number(updatedWsRows.value[0]!.files_changed) >= 1, 'Expected resumed & edited file in workspace diff');

    // 6. Search worktree code via searchWorktree -> finds editedInIde symbol!
    const searchRes = await client.command('searchWorktree', wsKey, { query: 'editedInIde' });
    assertApplied(searchRes, t);
    const searchOut = (searchRes.value as { result?: { total_matches?: number; hits?: { path: string; line: number }[] } }).result;
    assert.ok((searchOut?.total_matches ?? 0) >= 1, 'Expected searchWorktree to find editedInIde');
    assert.equal(searchOut?.hits?.[0]?.path, 'src/journey_check.ts');

    // 7. Fork the session -> clones history & sets parent_session_id!
    const forkRes = await client.command('forkSession', sessKey, {
      title: 'Forked journey branch',
      permission_mode: 'plan',
      runtime_kind: 'native',
    });
    assertApplied(forkRes, t);
    const forkOut = (forkRes.value as { result?: { session_id?: number } }).result;
    assert.ok(forkOut?.session_id && forkOut.session_id !== Number(sess.id));

    const forkedMsgs = await client.rows('message', { where: `session_id = ${forkOut!.session_id}`, limit: 50 });
    assert.ok(forkedMsgs.ok && forkedMsgs.value.length >= 2, 'Expected forked session to clone prior messages + fork marker');

    // 8. Wave 3: rename forked sub-session + pin + cross-session search!
    const forkedRows = await client.rows('session', { where: `id = ${forkOut!.session_id}`, limit: 1 });
    assert.ok(forkedRows.ok && forkedRows.value.length === 1);
    const forkedKey = await client.key('session', forkedRows.value[0]!);

    const renameRes = await client.command('renameSession', forkedKey, {
      title: 'Auth audit reviewer (renamed)',
      agent_role: 'reviewer',
    });
    assertApplied(renameRes, t);
    const renameOut = (renameRes.value as { result?: { title?: string; agent_role?: string } }).result;
    assert.equal(renameOut?.title, 'Auth audit reviewer (renamed)');
    assert.equal(renameOut?.agent_role, 'reviewer');

    const pinRes = await client.command('togglePinSession', forkedKey, { pinned: true });
    assertApplied(pinRes, t);

    const sessionSearchRes = await client.command('searchSessions', sessKey, {
      query: 'Auth audit reviewer',
    });
    assertApplied(sessionSearchRes, t);
    const sessionSearchOut = (
      sessionSearchRes.value as { result?: { total?: number; hits?: { session_id: number; title: string }[] } }
    ).result;
    assert.ok((sessionSearchOut?.total ?? 0) >= 1, 'Expected searchSessions to find renamed session');
    assert.ok(sessionSearchOut?.hits?.some((h) => h.session_id === forkOut!.session_id));

    // 9. Wave 3: syncGithubPr works cleanly with local branch fallback (ahead/behind) even without a live PR.
    const syncPrRes = await client.command('syncGithubPr', wsKey, { import_comments: false });
    assertApplied(syncPrRes, t);
    const syncPrOut = (syncPrRes.value as { result?: { ci_overall?: string; pr_state?: string } }).result;
    assert.ok(typeof syncPrOut?.pr_state === 'string');

    // 10. Wave 3: First-class multi-repo session attach -> cross-repo search -> detach!
    const allWorkspaces = await client.rows('workspace', { limit: 20 });
    const secondaryWs = allWorkspaces.ok
      ? allWorkspaces.value.find((w) => Number(w.id) !== Number(ws.id) && w.status !== 'archived')
      : undefined;
    if (secondaryWs) {
      const attachRes = await client.command('attachWorkspaceToSession', sessKey, {
        workspace_id: Number(secondaryWs.id),
        alias: 'secondary-repo',
        added_by: 'user',
      });
      assertApplied(attachRes, t);

      const multiSearchRes = await client.command('searchSessionWorkspaces', sessKey, {
        query: 'editedInIde',
        max_hits: 20,
      });
      assertApplied(multiSearchRes, t);
      const multiSearchOut = (
        multiSearchRes.value as { result?: { repos_searched?: number; total_matches?: number } }
      ).result;
      assert.ok((multiSearchOut?.total_matches ?? 0) >= 1, 'Expected cross-repo search to find symbol');

      const detachRes = await client.command('detachWorkspaceFromSession', sessKey, {
        workspace_id: Number(secondaryWs.id),
      });
      assertApplied(detachRes, t);
    }

    // 11. Revert the untracked file cleanly via revertWorktreeFile -> working tree returns to 0 changed files!
    const revertRes = await client.command('revertWorktreeFile', wsKey, { file_path: 'src/journey_check.ts' });
    assertApplied(revertRes, t);
    const revertOut = (revertRes.value as { result?: { files_changed?: number } }).result;
    assert.equal(revertOut?.files_changed, 0);

    // Stopping a paused task retires the request together with its checkpoint.
    assertApplied(await client.command('startSession', wsKey, {
      title: 'Stop before approving', agent_role: 'lead', runtime_kind: 'native', permission_mode: 'ask',
    }), t);
    const fresh = await client.rows('session', { where: `workspace_id = ${ws.id} and title = "Stop before approving"` });
    assert.ok(fresh.ok && fresh.value.length === 1);
    const task = fresh.value[0]!;
    const taskKey = await client.key('session', task);
    assertApplied(await client.command('sendPrompt', taskKey, { prompt: 'Create paused.ts with a greeting' }), t);
    const requests = await client.rows('approval', { where: `session_id = ${task.id} and status = pending` });
    assert.ok(requests.ok && requests.value.length === 1);
    const pendingKey = await client.key('approval', requests.value[0]!);
    assertApplied(await client.command('stopSession', taskKey, {}), t);
    const denied = await client.rows('approval', { where: `session_id = ${task.id} and status = denied` });
    assert.ok(denied.ok && denied.value.length === 1);
    const stale = await client.command('approveRequest', pendingKey, { decision_note: 'Outdated request' });
    assert.equal(stale.ok, false);
    const stopped = await client.rows('session', { where: `id = ${task.id}` });
    assert.ok(stopped.ok && stopped.value[0]?.status === 'stopped' && !stopped.value[0].checkpoint_json);
  } finally {
    // Clean up the test worktree from disk via archiveWorkspace.
    await client.command('archiveWorkspace', wsKey, {}).catch(() => undefined);
  }
});

test('Wave 38 journeys: forkSession before_message_id and openPrInWorkbench review/fix_ci intents', async (t) => {
  const host = await startApp(t);
  const client = host.client();

  // 1. Fork strictly before a chosen message ID (Edit & Fork From Any Turn).
  const sessions = await client.rows('session', { limit: 10 });
  assert.ok(sessions.ok && sessions.value.length > 0);
  const targetSession = sessions.value[0]!;
  const targetSessionId = Number(targetSession.id);
  const sessKey = await client.key('session', targetSession);

  const allMsgs = await client.rows('message', { limit: 200 });
  assert.ok(allMsgs.ok);
  const sessionMsgs = allMsgs.value
    .filter((m) => Number(m.session_id) === targetSessionId)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || Number(a.id) - Number(b.id));

  if (sessionMsgs.length >= 2) {
    const pivotMsg = sessionMsgs[1]!;
    const forkRes = await client.command('forkSession', sessKey, {
      title: 'Edited turn fork test',
      create_worktree: false,
      before_message_id: Number(pivotMsg.id),
    });
    assertApplied(forkRes, t);
    const forkedId = Number((forkRes.value as { result?: { session_id?: number } }).result?.session_id);
    assert.ok(forkedId > 0);

    const afterMsgs = await client.rows('message', { limit: 300 });
    assert.ok(afterMsgs.ok);
    const clonedMsgs = afterMsgs.value.filter(
      (m) => Number(m.session_id) === forkedId && m.tool_name !== 'fork_session',
    );
    assert.equal(clonedMsgs.length, 1, 'Expected only messages strictly prior to before_message_id to be cloned');
  }

  // 2. 1-Click PR Review & CI-Fix intents via openPrInWorkbench.
  const prs = await client.rows('github_pr', { limit: 10 });
  assert.ok(prs.ok);
  if (prs.value.length > 0) {
    const pr = prs.value[0]!;
    const prKey = await client.key('github_pr', pr);

    const reviewRes = await client.command('openPrInWorkbench', prKey, { intent: 'review' });
    assertApplied(reviewRes, t);
    const reviewOut = (reviewRes.value as { result?: { session_id?: number; suggested_prompt?: string } }).result;
    assert.ok((reviewOut?.session_id ?? 0) > 0);
    assert.ok(
      String(reviewOut?.suggested_prompt ?? '').includes(`PR #${pr.pr_number}`),
      'Review intent should return grounded PR review prompt',
    );

    const fixCiRes = await client.command('openPrInWorkbench', prKey, { intent: 'fix_ci' });
    assertApplied(fixCiRes, t);
    const fixCiOut = (fixCiRes.value as { result?: { session_id?: number; suggested_prompt?: string } }).result;
    assert.ok(
      String(fixCiOut?.suggested_prompt ?? '').includes('Fix failing CI checks'),
      'Fix CI intent should return structured CI-fix prompt',
    );
  }

  // 3. Wave 39: External editor dry-run handoff + Worktree Disk Hygiene scan.
  const workspaces = await client.rows('workspace', { limit: 10 });
  assert.ok(workspaces.ok && workspaces.value.length > 0);
  const wsKey = await client.key('workspace', workspaces.value[0]!);
  const editorRes = await client.command('openInExternalEditor', wsKey, {
    editor: 'vscode',
    dry_run: true,
  });
  assertApplied(editorRes, t);
  const editorOut = (editorRes.value as { result?: { editor?: string; command_preview?: string } }).result;
  assert.equal(editorOut?.editor, 'vscode');

  const repos = await client.rows('repository', { limit: 5 });
  assert.ok(repos.ok && repos.value.length > 0);
  const repoKey = await client.key('repository', repos.value[0]!);
  const hygieneRes = await client.command('inspectAndSweepWorktrees', repoKey, { sweep: false });
  assertApplied(hygieneRes, t);
  const hygieneOut = (hygieneRes.value as { result?: { report_json?: string; removed_count?: number } }).result;
  assert.equal(hygieneOut?.removed_count, 0);
  assert.ok(String(hygieneOut?.report_json ?? '').includes('totalWorktrees'));
});

test('merge train refuses malformed head maps without sending a merge request', async (t) => {
  const client = (await startApp(t)).client();
  const repos = await client.rows('repository', { limit: 1 });
  assert.ok(repos.ok && repos.value.length);
  const key = await client.key('repository', repos.value[0]!);
  for (const expected_heads of ['{', 'null', '[]', 'true', '"text"']) {
    const res = await client.command('mergePrTrain', key, { pr_ids_csv: '1', expected_heads });
    assert.ok(!res.ok);
    assert.ok(res.status < 500, res.message);
    assert.match(res.message, /Invalid train heads/);
  }
});
