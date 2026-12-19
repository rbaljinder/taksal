/**
 * Taksal resources: state machines, semantic tones, rollups, segments, and actions.
 * Machine verbs are offered automatically by Mistri's machine engine; only non-machine
 * commands are listed under `actions`.
 */
import { action, machine, now, rollup } from '@mistriwork/mistri/app';
import type { Resources } from './mistri-schema.d.ts';

export const resources = {
  approval: {
    access: 'write',
    recordLabel: '{tool_name} ({risk_level})',
    display: {
      status: {
        tone: {
          pending: 'warn',
          approved: 'good',
          denied: 'bad',
          expired: 'neutral',
          '*': 'neutral',
        },
      },
      risk_level: {
        tone: {
          high: 'bad',
          medium: 'warn',
          low: 'good',
          '*': 'neutral',
        },
      },
    },
    segments: {
      needs_you: { query: 'status = pending', label: 'Needs you' },
      approved_queue: { query: 'status = approved', label: 'Approved' },
      denied_queue: { query: 'status = denied', label: 'Denied' },
      expired_queue: { query: 'status = expired', label: 'Expired' },
    },
    machine: machine('status', {
      pending: {
        on: {
          approveRequest: 'approved',
          denyRequest: 'denied',
          expire: { to: 'expired', confirm: true },
        },
      },
      approved: { final: true },
      denied: { final: true },
      expired: { final: true },
    }),
    form: {
      defaults: { created_at: now },
      groups: [
        {
          label: 'Tool gate',
          fields: ['tool_name', 'session_id', 'workspace_id', 'risk_level', 'command_preview'],
        },
        { label: 'Decision', fields: ['decision_note', 'decided_by', 'created_at', 'decided_at'] },
      ],
    },
  },

  diff_comment: {
    access: 'write',
    recordLabel: '{file_path}:{line_number}',
    display: {
      status: {
        tone: {
          open: 'warn',
          sent_to_agent: 'info',
          resolved: 'good',
          '*': 'neutral',
        },
      },
    },
    segments: {
      open_feedback: { query: 'status = open', label: 'Open' },
      dispatched_feedback: { query: 'status = sent_to_agent', label: 'Sent to agent' },
      resolved_feedback: { query: 'status = resolved', label: 'Resolved' },
    },
    machine: machine(
      'status',
      {
        open: { on: { sendCommentToAgent: 'sent_to_agent' } },
        sent_to_agent: { on: { resolve: 'resolved' } },
        resolved: { final: true },
      },
      { entry: ['open', 'sent_to_agent'] },
    ),
    form: {
      defaults: { created_at: now },
      groups: [
        {
          label: 'Diff location',
          fields: ['workspace_id', 'session_id', 'file_path', 'line_number', 'created_at'],
        },
        { label: 'Review comment', fields: ['body'] },
      ],
      fields: {
        session_id: {
          where: { workspace_id: 'workspace_id' },
          help: 'Sessions belonging to the selected workspace.',
        },
      },
    },
  },

  message: {
    access: 'write',
    recordLabel: '{session_id.title} · {role}',
    display: {
      role: {
        tone: {
          user: 'info',
          assistant: 'good',
          steer: 'warn',
          tool: 'neutral',
          system: 'neutral',
          '*': 'neutral',
        },
      },
      tokens: { unit: 'tok' },
    },
    form: {
      show: ['session_id', 'role', 'content', 'reasoning', 'tool_name', 'model_used', 'tokens', 'created_at'],
      defaults: { created_at: now },
    },
  },

  plan_step: {
    access: 'write',
    recordLabel: '#{position} {title}',
    display: {
      status: {
        tone: {
          pending: 'neutral',
          in_progress: 'info',
          completed: 'good',
          blocked: 'bad',
          skipped: 'neutral',
          '*': 'neutral',
        },
      },
    },
  },

  tool_call: {
    access: 'write',
    recordLabel: '{tool_name} ({status})',
    display: {
      status: {
        tone: {
          running: 'info',
          completed: 'good',
          failed: 'bad',
          '*': 'neutral',
        },
      },
      duration_ms: { unit: 'ms' },
    },
  },

  terminal_log: {
    access: 'write',
    recordLabel: '{command}',
    display: {
      exit_code: {
        tone: {
          0: 'good',
          '*': 'bad',
        },
      },
    },
  },

  session_process: {
    access: 'write',
    recordLabel: '{name} ({kind})',
    display: {
      status: {
        tone: {
          healthy: 'good',
          running: 'info',
          starting: 'warn',
          unhealthy: 'bad',
          failed: 'bad',
          stopped: 'neutral',
          '*': 'neutral',
        },
      },
      kind: {
        tone: {
          docker: 'info',
          compose: 'info',
          process: 'good',
          discovered: 'warn',
          '*': 'neutral',
        },
      },
    },
    actions: {
      stopSessionService: action('Stop service', { command: 'stopSessionService' }),
    },
  },

  session_context_item: {
    access: 'write',
    recordLabel: '{title} ({kind})',
    display: {
      kind: {
        tone: {
          spec: 'info',
          file: 'good',
          skill: 'info',
          plugin: 'neutral',
          compaction: 'warn',
          note: 'neutral',
          '*': 'neutral',
        },
      },
      tokens_est: { unit: 'tok' },
    },
  },

  visual_snapshot: {
    access: 'write',
    recordLabel: '{label} ({viewport})',
    display: {
      viewport: {
        tone: {
          desktop: 'info',
          tablet: 'good',
          mobile: 'warn',
          '*': 'neutral',
        },
      },
      created_by: {
        tone: {
          agent: 'info',
          verify: 'good',
          user: 'neutral',
          '*': 'neutral',
        },
      },
    },
  },

  verification_run: {
    access: 'write',
    recordLabel: '{spec_path} ({status})',
    display: {
      status: {
        tone: {
          passed: 'good',
          warning: 'warn',
          failed: 'bad',
          '*': 'neutral',
        },
      },
      duration_ms: { unit: 'ms' },
    },
  },

  routine: {
    access: 'write',
    recordLabel: '{name} ({trigger_kind})',
    display: {
      last_status: {
        tone: {
          passed: 'good',
          warning: 'warn',
          failed: 'bad',
          idle: 'neutral',
          '*': 'neutral',
        },
      },
      enabled: {
        tone: { true: 'good', false: 'neutral', '*': 'neutral' },
      },
      kind: {
        tone: {
          visual_qa: 'info',
          ci_triage: 'warn',
          security_audit: 'good',
          cleanup: 'neutral',
          custom: 'neutral',
          '*': 'neutral',
        },
      },
      token_budget: { unit: 'tok' },
    },
    segments: {
      enabled_routines: { query: 'enabled = true', label: 'Enabled' },
      flagged_routines: { query: 'last_status = failed', label: 'Needs attention' },
    },
    rollups: { runs: rollup.count('routine_run') },
    actions: {
      runRoutineNow: action('Run routine now', { command: 'runRoutineNow' }),
      toggleRoutine: action('Enable / pause routine', { command: 'toggleRoutine' }),
    },
  },

  routine_run: {
    access: 'write',
    recordLabel: '{routine_id.name} ({status})',
    display: {
      status: {
        tone: {
          passed: 'good',
          warning: 'warn',
          failed: 'bad',
          '*': 'neutral',
        },
      },
      tokens_used: { unit: 'tok' },
      duration_ms: { unit: 'ms' },
    },
  },

  github_pr: {
    access: 'write',
    recordLabel: '{repo_slug}#{pr_number} {title}',
    display: {
      direction: {
        tone: {
          outbound: 'info',
          inbound: 'warn',
          '*': 'neutral',
        },
      },
      state: {
        tone: {
          open: 'info',
          draft: 'neutral',
          merged: 'good',
          closed: 'bad',
          '*': 'neutral',
        },
      },
      review_decision: {
        tone: {
          approved: 'good',
          changes_requested: 'bad',
          review_required: 'warn',
          commented: 'info',
          '*': 'neutral',
        },
      },
      ci_status: {
        tone: {
          passing: 'good',
          failing: 'bad',
          pending: 'warn',
          none: 'neutral',
          '*': 'neutral',
        },
      },
    },
    actions: {
      openPrInWorkbench: action('Open PR in worktree', { command: 'openPrInWorkbench' }),
      inspectGithubPr: action('Inspect PR diff & commits', { command: 'inspectGithubPr' }),
      submitPrReview: action('Submit GitHub review', { command: 'submitPrReview' }),
      mergeGithubPullRequest: action('Merge PR', { command: 'mergeGithubPullRequest' }),
      rerunGithubChecks: action('Re-run failed CI', { command: 'rerunGithubChecks' }),
      togglePrDraft: action('Toggle Draft / Ready', { command: 'togglePrDraft' }),
      replyGithubPr: action('Reply to PR thread', { command: 'replyGithubPr' }),
      submitBatchedPrReview: action('Submit batched inline review', { command: 'submitBatchedPrReview' }),
      resolveGithubThread: action('Resolve / reopen PR thread', { command: 'resolveGithubThread' }),
      updatePrBranchFromBase: action('Update PR branch from base', { command: 'updatePrBranchFromBase' }),
      fixAllPrThreads: action('Fix all unresolved PR threads', { command: 'fixAllPrThreads' }),
    },
  },

  connector: {
    access: 'write',
    recordLabel: '{name} ({provider})',
    display: {
      status: {
        tone: {
          connected: 'good',
          configured: 'info',
          disconnected: 'neutral',
          error: 'bad',
          '*': 'neutral',
        },
      },
      enabled: {
        tone: { true: 'good', false: 'neutral', '*': 'neutral' },
      },
    },
    actions: {
      syncConnector: action('Sync connector', { command: 'syncConnector' }),
      sendConnectorTestAlert: action('Send alert', { command: 'sendConnectorTestAlert' }),
    },
  },

  external_item: {
    access: 'write',
    recordLabel: '{external_key} {title}',
    display: {
      status: {
        tone: {
          unread: 'warn',
          open: 'info',
          in_progress: 'info',
          pinned: 'good',
          resolved: 'neutral',
          '*': 'neutral',
        },
      },
      priority: {
        tone: {
          high: 'bad',
          medium: 'warn',
          low: 'neutral',
          '*': 'neutral',
        },
      },
    },
    actions: {
      startSessionFromExternalItem: action('Start worktree session', { command: 'startSessionFromExternalItem' }),
      pinExternalItemToSession: action('Pin to session context', { command: 'pinExternalItemToSession' }),
    },
  },

  provider_account: {
    access: 'write',
    recordLabel: '{name} ({model_id})',
    display: {
      tier: {
        tone: {
          flagship: 'info',
          balanced: 'good',
          fast: 'warn',
          '*': 'neutral',
        },
      },
      status: {
        tone: {
          ready: 'good',
          rate_limited: 'warn',
          disabled: 'bad',
          '*': 'neutral',
        },
      },
      provider: {
        colors: {
          anthropic: 1,
          openai: 2,
          google: 3,
          openai_compatible: 4,
          acp_claude: 5,
          acp_codex: 6,
          acp_gemini: 3,
          cli_claude: 5,
          cli_codex: 6,
        },
      },
      tokens_used: { unit: 'tok' },
    },
    segments: {
      pool_ready: { query: 'status = ready', label: 'Ready' },
      pool_cooling: { query: 'status = rate_limited', label: 'Rate limited' },
      pool_disabled: { query: 'status = disabled', label: 'Disabled' },
      open: 'status is open',
    },
    machine: machine('status', {
      ready: { on: { markRateLimited: 'rate_limited', markDisabled: 'disabled' } },
      rate_limited: { on: { resetCooldown: 'ready', markDisabled: 'disabled' } },
      disabled: { final: true },
    }),
    form: {
      groups: [
        { label: 'Provider', fields: ['name', 'provider', 'model_id', 'priority'] },
        { label: 'Connection & quotas', fields: ['api_key_env', 'base_url', 'cooldown_until', 'requests_used', 'tokens_used'] },
      ],
    },
    rollups: { sessions: rollup.count('session') },
  },

  repository: {
    access: 'write',
    recordLabel: '{name} ({slug})',
    display: {
      active: {
        tone: { true: 'good', false: 'neutral', '*': 'neutral' },
      },
      watched: {
        tone: { true: 'info', false: 'neutral', '*': 'neutral' },
      },
    },
    form: {
      show: ['name', 'slug', 'local_path', 'default_branch', 'setup_script', 'remote_url', 'active', 'watched'],
    },
    rollups: { workspaces: rollup.count('workspace') },
    actions: {
      createWorkspace: action('New workspace', { command: 'createWorkspace' }),
      launchRace: action('Launch race', { command: 'launchRace' }),
      createRoutine: action('New routine', { command: 'createRoutine' }),
      discoverGithubRepos: action('Browse GitHub repos', { command: 'discoverGithubRepos' }),
      toggleWatchRepository: action('Watch / unwatch repo', { command: 'toggleWatchRepository' }),
      registerGithubRepo: action('Add GitHub repo', { command: 'registerGithubRepo' }),
      syncGithubCockpit: action('Sync GitHub PRs & inbox', { command: 'syncGithubCockpit' }),
      listGithubActionsRuns: action('List GitHub Actions runs', { command: 'listGithubActionsRuns' }),
      inspectGithubActionJob: action('Inspect Actions job logs', { command: 'inspectGithubActionJob' }),
      cancelGithubActionRun: action('Cancel Actions run', { command: 'cancelGithubActionRun' }),
      dispatchGithubWorkflowCmd: action('Dispatch GitHub workflow', { command: 'dispatchGithubWorkflowCmd' }),
      mergePrTrain: action('Run coordinated PR merge train', { command: 'mergePrTrain' }),
      upsertConnector: action('Configure connector', { command: 'upsertConnector' }),
      openDesktopAppWindow: action('Open as Standalone App Window', { command: 'openDesktopAppWindow' }),
      inspectEnvironmentDoctor: action('Environment & Provider Doctor', { command: 'inspectEnvironmentDoctor' }),
      launchCliSignIn: action('Launch CLI Sign-In', { command: 'launchCliSignIn' }),
      runSwarmConductor: action('Launch Autonomous Swarm DAG', { command: 'runSwarmConductor' }),
    },
  },

  session_workspace: {
    access: 'write',
    recordLabel: '{alias} ({role})',
    display: {
      role: {
        tone: {
          primary: 'info',
          secondary: 'good',
          '*': 'neutral',
        },
      },
      added_by: {
        tone: {
          user: 'info',
          agent: 'warn',
          auto: 'neutral',
          '*': 'neutral',
        },
      },
    },
  },

  session: {
    access: 'write',
    display: {
      title: { icon: { mark: 'terminal', toneOf: 'status' } },
      status: {
        tone: {
          idle: 'info',
          running: 'info',
          awaiting_approval: 'warn',
          completed: 'good',
          failed: 'bad',
          stopped: 'neutral',
          '*': 'neutral',
        },
      },
      permission_mode: {
        tone: {
          plan: 'info',
          ask: 'warn',
          auto: 'good',
          '*': 'neutral',
        },
      },
      runtime_kind: {
        colors: {
          native: 1,
          acp_claude: 5,
          acp_codex: 6,
          acp_gemini: 3,
          acp_custom: 4,
        },
      },
      agent_role: {
        colors: {
          lead: 1,
          coder: 2,
          researcher: 3,
          reviewer: 4,
          cli_worker: 5,
        },
      },
      pinned: {
        tone: { true: 'warn', false: 'neutral', '*': 'neutral' },
      },
      archived: {
        tone: { true: 'neutral', false: 'good', '*': 'neutral' },
      },
      full_access: {
        tone: { true: 'warn', false: 'neutral', '*': 'neutral' },
      },
      tokens_used: { unit: 'tok' },
    },
    segments: {
      waiting_human: { query: 'status = awaiting_approval', label: 'Needs you' },
      active_threads: { query: 'status = running', label: 'Running' },
      ready_threads: { query: 'status = idle', label: 'Idle' },
      finished_threads: { query: 'status = completed', label: 'Completed' },
      failed_threads: { query: 'status = failed', label: 'Failed' },
      stopped_threads: { query: 'status = stopped', label: 'Stopped' },
      open: 'status is open',
    },
    machine: machine(
      'status',
      {
        idle: {
          on: {
            sendPrompt: { to: ['idle', 'awaiting_approval', 'failed'], label: 'Send prompt' },
            spawnSubagent: { to: ['idle', 'running', 'awaiting_approval', 'completed'], label: 'Spawn sub-agent' },
            markRunning: 'running',
            markAwaitingApproval: 'awaiting_approval',
            complete: 'completed',
            markFailed: { to: 'failed', confirm: true },
            stopSession: { to: 'stopped', confirm: true },
          },
        },
        running: {
          on: {
            sendPrompt: { to: ['idle', 'awaiting_approval', 'failed'], label: 'Send prompt' },
            spawnSubagent: { to: ['idle', 'running', 'awaiting_approval', 'completed'], label: 'Spawn sub-agent' },
            markIdle: 'idle',
            markAwaitingApproval: 'awaiting_approval',
            complete: 'completed',
            markFailed: { to: 'failed', confirm: true },
            stopSession: { to: 'stopped', confirm: true },
          },
        },
        awaiting_approval: {
          on: {
            spawnSubagent: { to: ['idle', 'running', 'awaiting_approval', 'completed'], label: 'Spawn sub-agent' },
            markIdle: 'idle',
            markRunning: 'running',
            complete: 'completed',
            markFailed: { to: 'failed', confirm: true },
            stopSession: { to: 'stopped', confirm: true },
          },
        },
        completed: { final: true },
        failed: { final: true },
        stopped: { final: true },
      },
      { entry: ['idle', 'running', 'awaiting_approval', 'completed'] },
    ),
    form: {
      show: [
        'title', 'workspace_id', 'parent_session_id', 'provider_account_id', 'agent_role',
        'runtime_kind', 'permission_mode', 'full_access', 'model_override', 'race_group', 'pinned', 'archived',
        'turns_count', 'tokens_used', 'last_error', 'created_at', 'updated_at',
      ],
      defaults: { created_at: now, updated_at: now },
      fields: {
        parent_session_id: {
          where: { workspace_id: 'workspace_id' },
          help: 'Optional parent session when spawning a sub-agent.',
        },
      },
    },
    rollups: {
      approvals: rollup.count('approval'),
      diff_comments: rollup.count('diff_comment'),
      messages: rollup.count('message'),
      plan_steps: rollup.count('plan_step'),
      tool_calls: rollup.count('tool_call'),
      workspaces: rollup.count('session_workspace'),
      processes: rollup.count('session_process'),
      context_items: rollup.count('session_context_item'),
      visual_snapshots: rollup.count('visual_snapshot'),
      verification_runs: rollup.count('verification_run'),
    },
    actions: {
      steerSession: action('Steer agent', { command: 'steerSession' }),
      switchModel: action('Switch model', { command: 'switchModel' }),
      forkSession: action('Fork session', { command: 'forkSession' }),
      renameSession: action('Rename session', { command: 'renameSession' }),
      togglePinSession: action('Pin / unpin', { command: 'togglePinSession' }),
      archiveSession: action('Archive / restore', { command: 'archiveSession' }),
      searchSessions: action('Search sessions', { command: 'searchSessions' }),
      attachWorkspaceToSession: action('Attach repo', { command: 'attachWorkspaceToSession' }),
      detachWorkspaceFromSession: action('Detach repo', { command: 'detachWorkspaceFromSession' }),
      searchSessionWorkspaces: action('Search session repos', { command: 'searchSessionWorkspaces' }),
      createMultiRepoPRs: action('Open linked PRs', { command: 'createMultiRepoPRs' }),
      startSessionService: action('Start service', { command: 'startSessionService' }),
      syncSessionServices: action('Sync services', { command: 'syncSessionServices' }),
      inspectPreviewApp: action('Inspect preview', { command: 'inspectPreviewApp' }),
      captureSessionViewports: action('Capture viewports', { command: 'captureSessionViewports' }),
      runSessionVerification: action('Verify spec & code', { command: 'runSessionVerification' }),
      syncSessionSkills: action('Sync skills & plugins', { command: 'syncSessionSkills' }),
      upsertSessionContext: action('Pin or toggle context', { command: 'upsertSessionContext' }),
      compactSessionContext: action('Compact context', { command: 'compactSessionContext' }),
      updateSessionBudget: action('Update budget & auto-compact', { command: 'updateSessionBudget' }),
      searchSymbolsAndFiles: action('Quick-open files & symbols', { command: 'searchSymbolsAndFiles' }),
      discoverSessionServices: action('Discover repo services', { command: 'discoverSessionServices' }),
      interactPreviewApp: action('Interact with live preview', { command: 'interactPreviewApp' }),
      inspectSessionPrompt: action('Inspect assembled prompt & repo map', { command: 'inspectSessionPrompt' }),
      searchUnifiedHistory: action('Search unified session & tool history', { command: 'searchUnifiedHistory' }),
      saveSessionContextPack: action('Save .taksal/packs context pack', { command: 'saveSessionContextPack' }),
      applySessionContextPack: action('Apply .taksal/packs context pack', { command: 'applySessionContextPack' }),
      runWorktreeDbHook: action('Run worktree DB seed/reset hook', { command: 'runWorktreeDbHook' }),
      adoptDiscoveredPort: action('Adopt listening local port', { command: 'adoptDiscoveredPort' }),
      cancelActiveSessionTurn: action('Cancel active agent turn', { command: 'cancelActiveSessionTurn' }),
      probeExternalMcpServers: action('Probe external .mcp.json servers', { command: 'probeExternalMcpServers' }),
      runSessionEvalBenchmark: action('Run pass@k & USD cost eval benchmark', { command: 'runSessionEvalBenchmark' }),
      listSessionCheckpoints: action('List per-turn worktree checkpoints', { command: 'listSessionCheckpoints' }),
      rewindWorktreeCheckpoint: action('Rewind worktree to turn checkpoint', { command: 'rewindWorktreeCheckpoint' }),
      inspectSessionHygiene: action('Inspect context hygiene & stale pins', { command: 'inspectSessionHygiene' }),
      compactAndContinueSession: action('Compact & continue into fresh session', { command: 'compactAndContinueSession' }),
      runModelShootout: action('Run parallel Model Shootout Lab', { command: 'runModelShootout' }),
      runAutoRepairLoop: action('Run bounded Auto-Repair Loop', { command: 'runAutoRepairLoop' }),
    },
  },

  workspace: {
    access: 'write',
    recordLabel: '{name} [{branch}]',
    display: {
      status: {
        tone: {
          provisioning: 'info',
          ready: 'good',
          running: 'info',
          needs_review: 'warn',
          merged: 'good',
          archived: 'neutral',
          '*': 'neutral',
        },
      },
      is_race_winner: {
        tone: { true: 'good', false: 'neutral', '*': 'neutral' },
      },
      insertions: { unit: '+' },
      deletions: { unit: '-' },
    },
    segments: {
      in_review: { query: 'status = needs_review', label: 'Needs review' },
      in_flight: { query: 'status = running', label: 'Running' },
      ready_trees: { query: 'status = ready', label: 'Ready' },
      merged_trees: { query: 'status = merged', label: 'Merged' },
      archived_trees: { query: 'status = archived', label: 'Archived' },
      open: 'status is open',
    },
    machine: machine(
      'status',
      {
        provisioning: {
          on: {
            startSession: { to: ['ready', 'running'], label: 'Start session' },
            markReady: 'ready',
            archiveWorkspace: 'archived',
          },
        },
        ready: {
          on: {
            startSession: { to: ['ready', 'running'], label: 'Start session' },
            markRunning: 'running',
            commitWorkspace: 'needs_review',
            mergeWorkspace: { to: 'merged', label: 'Merge to base' },
            archiveWorkspace: 'archived',
          },
        },
        running: {
          on: {
            startSession: { to: ['ready', 'running'], label: 'Start session' },
            markReady: 'ready',
            commitWorkspace: 'needs_review',
            mergeWorkspace: { to: 'merged', label: 'Merge to base' },
            archiveWorkspace: 'archived',
          },
        },
        needs_review: {
          on: {
            startSession: { to: ['ready', 'running', 'needs_review'], label: 'Start session' },
            markRunning: 'running',
            commitWorkspace: 'needs_review',
            mergeWorkspace: { to: 'merged', label: 'Merge to base' },
            markMerged: 'merged',
            archiveWorkspace: 'archived',
          },
        },
        merged: { on: { archiveWorkspace: 'archived' } },
        archived: { final: true },
      },
      { entry: ['provisioning', 'ready', 'running'] },
    ),
    form: {
      defaults: { created_at: now },
      groups: [
        {
          label: 'Git worktree',
          fields: ['name', 'repository_id', 'branch', 'base_branch', 'worktree_path', 'is_race_winner'],
        },
        {
          label: 'Diff telemetry',
          fields: ['files_changed', 'insertions', 'deletions', 'pr_url', 'created_at'],
        },
        { label: 'Diff summary', fields: ['diff_summary'] },
      ],
    },
    rollups: {
      approvals: rollup.count('approval'),
      diff_comments: rollup.count('diff_comment'),
      sessions: rollup.count('session'),
      terminal_logs: rollup.count('terminal_log'),
    },
    actions: {
      refreshDiff: action('Refresh diff', { command: 'refreshDiff' }),
      addDiffComment: action('Add diff comment', { command: 'addDiffComment' }),
      pickRaceWinner: action('Pick race winner', { command: 'pickRaceWinner' }),
      readWorktreeFile: action('Inspect worktree file', { command: 'readWorktreeFile' }),
      saveWorktreeFile: action('Save worktree file', { command: 'saveWorktreeFile' }),
      runTerminalCommand: action('Run worktree command', { command: 'runTerminalCommand' }),
      searchWorktree: action('Search worktree', { command: 'searchWorktree' }),
      revertWorktreeFile: action('Revert file', { command: 'revertWorktreeFile' }),
      createPullRequest: action('Open GitHub PR', { command: 'createPullRequest' }),
      syncGithubPr: action('Sync GitHub PR & CI', { command: 'syncGithubPr' }),
      fetchFailedCi: action('Fetch failing CI logs', { command: 'fetchFailedCi' }),
      writeMcpConfigToRepo: action('Write .mcp.json to repo', { command: 'writeMcpConfigToRepo' }),
      runGitWorktreeOp: action('Run worktree Git op (stage/unstage/stash/amend/rebase)', { command: 'runGitWorktreeOp' }),
      runAiDiffReview: action('Run pre-PR diff review', { command: 'runAiDiffReview' }),
      runGitHunkOp: action('Stage/revert diff hunk or apply patch', { command: 'runGitHunkOp' }),
      cancelTerminalCommand: action('Stop running terminal command', { command: 'cancelTerminalCommand' }),
      applyVerifiedChatPatch: action('Apply verified chat patch', { command: 'applyVerifiedChatPatch' }),
    },
  },
} satisfies Resources;
