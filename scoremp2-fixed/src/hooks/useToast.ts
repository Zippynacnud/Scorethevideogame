import { useCallback, useRef, useState } from 'react';

export function useToast(durationMs = 1800) {
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const showToast = useCallback(
    (text: string) => {
      setToastMsg(text);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToastMsg(null), durationMs);
    },
    [durationMs]
  );

  return { toastMsg, showToast };
}
