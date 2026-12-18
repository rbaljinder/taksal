import { memo, useEffect, useState, type CSSProperties } from 'react';

/**
 * Isolated leaf timer for active agent turns so 5Hz elapsed ticks
 * never trigger re-renders in the 7,000-line workbench root.
 */
export const TurnElapsedLabel = memo(function TurnElapsedLabel({
  startedAt,
  decimals = 0,
  style,
}: {
  readonly startedAt: number | null | undefined;
  readonly decimals?: 0 | 1;
  readonly style?: CSSProperties;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), decimals === 1 ? 250 : 1000);
    return () => window.clearInterval(id);
  }, [startedAt, decimals]);

  if (!startedAt) return null;
  const sec = Math.max(0, (now - startedAt) / 1000);
  if (sec <= 0) return null;
  return (
    <span className="tk-num" style={style}>
      {decimals === 1 ? `${sec.toFixed(1)}s` : `${Math.floor(sec)}s`}
    </span>
  );
});
