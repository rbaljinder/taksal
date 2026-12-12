/**
 * Responsive Mobile / Tablet PWA Bottom Tab Bar (`pages/workbench/MobileWorkspaceNav.tsx`).
 *
 * Wave 57: Extracted out of `pages/workbench.page.tsx` and memoized.
 */
import { memo } from 'react';

export interface MobileWorkspaceNavProps {
  readonly sidebarOpen: boolean;
  readonly chatFocused: boolean;
  readonly diffFocused: boolean;
  readonly approvalsOpen: boolean;
  readonly diffCount: number;
  readonly approvalCount: number;
  readonly onToggleSessions: () => void;
  readonly onFocusChat: () => void;
  readonly onFocusDiff: () => void;
  readonly onOpenApprovals: () => void;
}

export const MobileWorkspaceNav = memo(function MobileWorkspaceNav({
  sidebarOpen,
  chatFocused,
  diffFocused,
  approvalsOpen,
  diffCount,
  approvalCount,
  onToggleSessions,
  onFocusChat,
  onFocusDiff,
  onOpenApprovals,
}: MobileWorkspaceNavProps) {
  return (
    <nav className="tk-mobile-nav" aria-label="Mobile workspace navigation">
      <button
        type="button"
        className="tk-mobile-nav-btn"
        data-active={sidebarOpen ? 'true' : undefined}
        onClick={onToggleSessions}
      >
        Sessions
      </button>
      <button
        type="button"
        className="tk-mobile-nav-btn"
        data-active={chatFocused ? 'true' : undefined}
        onClick={onFocusChat}
      >
        Chat
      </button>
      <button
        type="button"
        className="tk-mobile-nav-btn"
        data-active={diffFocused ? 'true' : undefined}
        onClick={onFocusDiff}
      >
        Diff ({diffCount})
      </button>
      <button
        type="button"
        className="tk-mobile-nav-btn"
        data-active={approvalsOpen ? 'true' : undefined}
        onClick={onOpenApprovals}
      >
        Needs You{approvalCount > 0 ? ` (${approvalCount})` : ''}
      </button>
    </nav>
  );
});
