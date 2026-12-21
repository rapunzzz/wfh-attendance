import { useEffect, useState } from 'react';

export const MIN_LOADING_MS = 1000;

export async function waitForLoading(startedAt: number) {
  const remaining = MIN_LOADING_MS - (performance.now() - startedAt);
  if (remaining > 0) await new Promise<void>(resolve => window.setTimeout(resolve, remaining));
}

export function useLoadingMinimum() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), MIN_LOADING_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return ready;
}

export function WorkdayLoading({ label }: { label: string }) {
  return <div className="workday-loading" role="status">
    <svg className="loading-capsule" viewBox="0 0 100 72" width="100" height="72" fill="none" aria-hidden="true">
      <circle className="loading-orbit" cx="50" cy="36" r="32" pathLength="100" strokeDasharray="27 73"/>
      <g transform="rotate(-32 50 36)"><rect x="32" y="28" width="36" height="16" rx="8"/><path d="M50 28v16"/><path className="loading-half" d="M50 29h10a7 7 0 0 1 0 14H50z"/></g>
    </svg>
    <strong>{label}</strong>
  </div>;
}
