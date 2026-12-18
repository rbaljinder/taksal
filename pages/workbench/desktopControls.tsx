import { useEffect, useState, type KeyboardEvent } from 'react';
import { clamp } from './desktopLayout.ts';

export function useWindowSize() {
  const size = () => typeof window === 'undefined' ? { width: 1440, height: 900 }
    : { width: window.innerWidth, height: window.innerHeight };
  const [viewport, setViewport] = useState(size);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const next = size();
        setViewport(prev => (prev.width === next.width && prev.height === next.height ? prev : next));
      });
    };
    window.addEventListener('resize', update, { passive: true });
    return () => {
      window.removeEventListener('resize', update);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);
  return viewport;
}

export function resizeKeys(label: string, value: number, min: number, max: number,
  change: (size: number) => void, reset: () => void, reverse = false, horizontal = false) {
  return {
    role: 'separator', tabIndex: 0, 'aria-label': label,
    'aria-orientation': horizontal ? 'horizontal' as const : 'vertical' as const,
    'aria-valuenow': Math.round(value), 'aria-valuemin': Math.round(min), 'aria-valuemax': Math.round(max),
    'aria-valuetext': Math.round(value) + ' pixels',
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 48 : 12;
      const direction = e.key === (horizontal ? 'ArrowUp' : 'ArrowLeft') ? -1 :
        e.key === (horizontal ? 'ArrowDown' : 'ArrowRight') ? 1 : 0;
      if (e.key === 'Enter') reset();
      else if (e.key === 'Home') change(min);
      else if (e.key === 'End') change(max);
      else if (direction) change(clamp(value + direction * step * (reverse ? -1 : 1), min, max));
      else return;
      e.preventDefault();
    },
  };
}
