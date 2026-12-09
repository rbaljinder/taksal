/**
 * Processes, Docker, DB Hooks & Local Port Adoption Bottom Drawer Panel (`pages/workbench/ProcessesDrawerPanel.tsx`).
 *
 * Wave 32 modular extraction out of `pages/workbench.page.tsx`:
 * - Launch & discover session dev servers / Docker Compose services with isolated ports.
 * - Run worktree DB hooks and adopt discovered local listening ports.
 * - Detect cross-worktree port collisions, inspect live CPU/RAM telemetry, and send crash logs to agent.
 */
import { TerminalOutput } from '@mistriwork/agent-ui';
import { TextField } from '@mistriwork/mistri/page';
import { statusDotColor } from './uiPrimitives.tsx';

export interface ProcessItemView {
  readonly id: number;
  readonly session_id: number;
  readonly kind: string;
  readonly name: string;
  readonly command: string;
  readonly pid: number | null;
  readonly port: number | null;
  readonly preview_url: string | null;
  readonly status: string;
  readonly log_tail: string | null;
}

export interface ServicePresetView {
  readonly name: string;
  readonly command: string;
  readonly source: string;
  readonly kind: string;
  readonly defaultPort?: number;
  readonly port?: number;
}

export interface DiscoveredDbHookView {
  readonly name: string;
  readonly command: string;
  readonly source: string;
}

export interface DiscoveredPortView {
  readonly port: number;
  readonly processName: string;
  readonly previewUrl: string;
  readonly pid?: number | null;
}

export interface ProcessesDrawerPanelProps {
  readonly hasActiveSession: boolean;
  readonly busy: boolean;
  readonly processScope: 'session' | 'fleet';
  readonly sessionProcesses: readonly ProcessItemView[];
  readonly allFleetProcesses: readonly ProcessItemView[];
  readonly serviceNameInput: string;
  readonly serviceCmdInput: string;
  readonly servicePresets: readonly ServicePresetView[];
  readonly discoveredDbHooks: readonly DiscoveredDbHookView[];
  readonly discoveredPorts: readonly DiscoveredPortView[];
  readonly selectedLogProcId: number | undefined;
  readonly procTelemetry: Record<number, { readonly cpuPct: number; readonly memMb: number }>;
  readonly onServiceNameChange: (val: string) => void;
  readonly onServiceCmdChange: (val: string) => void;
  readonly onStartService: (opts: {
    name: string;
    command: string;
    port?: number;
    processId?: number;
    openPreview?: boolean;
  }) => void;
  readonly onStopService: (processId: number) => void;
  readonly onDiscoverServices: () => void;
  readonly onRunDbHook: (hook: { name: string; command: string }) => void;
  readonly onAdoptPort: (port: DiscoveredPortView) => void;
  readonly onOpenPreview: (proc: ProcessItemView, active: boolean) => void;
  readonly onToggleLogProc: (procId: number | undefined) => void;
  readonly onSendLogsToAgent: (proc: ProcessItemView) => void;
}

export function ProcessesDrawerPanel({
  hasActiveSession,
  busy,
  processScope,
  sessionProcesses,
  allFleetProcesses,
  serviceNameInput,
  serviceCmdInput,
  servicePresets,
  discoveredDbHooks,
  discoveredPorts,
  selectedLogProcId,
  procTelemetry,
  onServiceNameChange,
  onServiceCmdChange,
  onStartService,
  onStopService,
  onDiscoverServices,
  onRunDbHook,
  onAdoptPort,
  onOpenPreview,
  onToggleLogProc,
  onSendLogsToAgent,
}: ProcessesDrawerPanelProps) {
  const visibleProcesses = processScope === 'fleet' ? allFleetProcesses : sessionProcesses;
  const activeByPort = new Map<number, ProcessItemView[]>();
  for (const fp of allFleetProcesses) {
    if (!fp.port || !['healthy', 'running', 'starting'].includes(fp.status)) continue;
    const arr = activeByPort.get(fp.port) ?? [];
    arr.push(fp);
    activeByPort.set(fp.port, arr);
  }
  const portCollisions = Array.from(activeByPort.entries()).filter(([, arr]) => arr.length >= 2);
  const targetProc = selectedLogProcId ? visibleProcesses.find((p) => p.id === selectedLogProcId) ?? null : null;
  const targetIsError =
    targetProc !== null &&
    (targetProc.status === 'failed' || targetProc.status === 'unhealthy' || targetProc.status === 'stopped');

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <form
        style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!serviceCmdInput.trim()) return;
          onStartService({
            name: serviceNameInput.trim() || 'service',
            command: serviceCmdInput.trim(),
          });
          onServiceCmdChange('');
        }}
      >
        <div className="tk-compact-field" style={{ width: 130 }}>
          <TextField
            label="Service name"
            labelHidden
            value={serviceNameInput}
            onValueChange={onServiceNameChange}
            placeholder="web-app"
          />
        </div>
        <div className="tk-compact-field" style={{ flex: 1, minWidth: 220 }}>
          <TextField
            label="Service command"
            labelHidden
            value={serviceCmdInput}
            onValueChange={onServiceCmdChange}
            placeholder="npm run dev  ·  docker compose up -d  ·  docker run -d -p 4212:5432 postgres:16"
          />
        </div>
        <button
          type="submit"
          className="tk-primary-cta"
          disabled={busy || !hasActiveSession || !serviceCmdInput.trim()}
        >
          Start
        </button>
        <button
          type="button"
          className="tk-ghost tk-ghost-sm"
          disabled={busy || !hasActiveSession}
          onClick={onDiscoverServices}
          title="Auto-detect dev servers and services from package.json, docker-compose.yml, Makefile, and .taksal/services.json"
        >
          Discover Presets
        </button>
        <button
          type="button"
          className="tk-ghost tk-ghost-sm"
          disabled={busy || !hasActiveSession}
          onClick={() =>
            onStartService({
              name: 'test-http',
              command: 'taksal:demo-http',
              openPreview: true,
            })
          }
        >
          + Demo HTTP App
        </button>
      </form>

      {servicePresets.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', fontSize: 11.5 }}>
          <span style={{ color: 'var(--ink-muted)', fontWeight: 600 }}>Detected presets:</span>
          {servicePresets.map((preset) => {
            const pPort = preset.defaultPort ?? preset.port;
            return (
              <button
                key={`${preset.source}:${preset.name}`}
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ fontFamily: 'var(--mono)', fontSize: 11 }}
                disabled={busy}
                onClick={() =>
                  onStartService({
                    name: preset.name,
                    command: preset.command,
                    ...(pPort ? { port: pPort } : {}),
                    openPreview: preset.kind === 'process',
                  })
                }
                title={`${preset.command} (${preset.source})`}
              >
                + {preset.name}
                {pPort ? ` :${pPort}` : ''}
              </button>
            );
          })}
        </div>
      )}

      {(discoveredDbHooks.length > 0 || discoveredPorts.length > 0) && hasActiveSession && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5 }}>
          {discoveredDbHooks.length > 0 && (
            <>
              <span style={{ color: 'var(--ink-muted)', fontWeight: 600 }}>DB Hooks:</span>
              {discoveredDbHooks.map((hk) => (
                <button
                  key={`${hk.source}:${hk.command}`}
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}
                  disabled={busy}
                  onClick={() => onRunDbHook({ name: hk.name, command: hk.command })}
                  title={`Run ${hk.command} inside isolated worktree`}
                >
                  ↻ {hk.name}
                </button>
              ))}
            </>
          )}
          {discoveredPorts.length > 0 && (
            <>
              <span style={{ color: 'var(--ink-muted)', fontWeight: 600, marginLeft: 4 }}>Adopt Local Port:</span>
              {discoveredPorts.slice(0, 4).map((dp) => (
                <button
                  key={dp.port}
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ fontFamily: 'var(--mono)', fontSize: 10.5, color: 'var(--accent)' }}
                  disabled={busy}
                  onClick={() => onAdoptPort(dp)}
                  title={`Adopt ${dp.processName} listening on ${dp.previewUrl}`}
                >
                  + Adopt :{dp.port} ({dp.processName})
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {portCollisions.length > 0 && (
        <div
          style={{
            padding: '5px 10px',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--status-warning)',
            background: 'color-mix(in srgb, var(--status-warning) 10%, var(--surface))',
            fontSize: 11.5,
            color: 'var(--status-warning)',
            fontFamily: 'var(--mono)',
          }}
        >
          Port collision detected:{' '}
          {portCollisions
            .map(([port, arr]) => `:${port} (${arr.map((x) => `${x.name} #S${x.session_id}`).join(' vs ')})`)
            .join(' · ')}
        </div>
      )}

      {visibleProcesses.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '8px 4px' }}>
          No tracked processes or Docker containers {processScope === 'fleet' ? 'across any worktree' : 'in this session'} yet. Click <strong>Discover Presets</strong> or start a dev server / Compose stack above (auto-injected with isolated <code>PORT</code>, <code>TAKSAL_SVC_*_URL</code> &amp; <code>COMPOSE_PROJECT_NAME</code>).
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: selectedLogProcId ? 'minmax(0, 1.15fr) minmax(0, 1fr)' : 'minmax(0, 1fr)',
            gap: 8,
            flex: 1,
            minHeight: 0,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, overflow: 'auto' }}>
            {visibleProcesses.map((proc) => {
              const active = proc.status === 'healthy' || proc.status === 'running' || proc.status === 'starting';
              const isLogOpen = selectedLogProcId === proc.id;
              const telem = proc.pid ? procTelemetry[proc.pid] : undefined;
              return (
                <div
                  key={proc.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--line)',
                    background: isLogOpen ? 'var(--raised)' : 'var(--surface)',
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 'var(--radius)',
                        background:
                          proc.status === 'healthy'
                            ? 'var(--status-good)'
                            : proc.status === 'running' || proc.status === 'starting'
                              ? 'var(--status-info)'
                              : statusDotColor(proc.status),
                        flexShrink: 0,
                      }}
                    />
                    <strong style={{ fontSize: 12 }}>{proc.name}</strong>
                    <span
                      style={{
                        fontSize: 10,
                        fontFamily: 'var(--mono)',
                        padding: '1px 5px',
                        borderRadius: 'var(--radius)',
                        border: '1px solid var(--line)',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      {proc.kind}
                    </span>
                    {proc.port ? (
                      <span className="tk-num" style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>
                        :{proc.port}
                      </span>
                    ) : null}
                    {telem && (
                      <span className="tk-num" style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                        {telem.cpuPct}% · {telem.memMb}MB
                      </span>
                    )}
                    <span style={{ fontSize: 11, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {proc.status} · {proc.command}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                    {(proc.preview_url || proc.port) && (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        onClick={() => onOpenPreview(proc, active)}
                      >
                        Preview
                      </button>
                    )}
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      data-active={isLogOpen ? 'true' : undefined}
                      onClick={() => onToggleLogProc(isLogOpen ? undefined : proc.id)}
                    >
                      Logs
                    </button>
                    {active ? (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        disabled={busy}
                        onClick={() => onStopService(proc.id)}
                      >
                        Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="tk-ghost tk-ghost-sm"
                        style={{ color: 'var(--accent)', fontWeight: 600 }}
                        disabled={busy}
                        onClick={() =>
                          onStartService({
                            name: proc.name,
                            command: proc.command,
                            port: proc.port ?? undefined,
                            processId: proc.id,
                          })
                        }
                      >
                        Start
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {targetProc && (
            <div style={{ minHeight: 0, display: 'flex', flexDirection: 'column', gap: 4, overflow: 'hidden' }}>
              {targetProc.log_tail && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    style={{
                      color: targetIsError ? 'var(--status-critical)' : 'var(--accent)',
                      fontWeight: 600,
                    }}
                    onClick={() => onSendLogsToAgent(targetProc)}
                  >
                    {targetIsError ? 'Send Crash Logs to Agent' : 'Send Logs to Agent'}
                  </button>
                </div>
              )}
              <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                <TerminalOutput
                  title={`${targetProc.name} (${targetProc.kind}${targetProc.port ? ` :${targetProc.port}` : ''})`}
                  text={targetProc.log_tail || 'No log output captured yet.'}
                  searchable
                  autoFollow
                  virtualizeThreshold={200}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
