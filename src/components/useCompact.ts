// Watches the compact (mobile / narrow window) layout breakpoint so desktop stays untouched.

import { useEffect, useState } from 'react';

export const COMPACT_QUERY = '(max-width: 820px)';

export function useCompact(): boolean {
  const [compact, setCompact] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(COMPACT_QUERY).matches : false));
  useEffect(() => {
    const mq = window.matchMedia(COMPACT_QUERY);
    const onChange = () => setCompact(mq.matches);
    setCompact(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return compact;
}
