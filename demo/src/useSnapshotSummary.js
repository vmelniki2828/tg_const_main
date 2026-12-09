import { useEffect, useState } from 'react';
import { loadSnapshotSummary } from './workspace-api';

export function useSnapshotSummary(enabled, start, end, bot, loader = loadSnapshotSummary) {
  const key = [start, end, bot].join('/');
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    loader({ start, end, bot }, controller.signal).then(
      summary => { if (!controller.signal.aborted) setResult({ key, summary }); },
      () => { if (!controller.signal.aborted) setResult({ key, error: true }); },
    );
    return () => controller.abort();
  }, [enabled, key, start, end, bot, loader]);
  return enabled && result?.key === key ? result : null;
}
