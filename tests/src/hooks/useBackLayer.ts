import { useEffect, useRef } from 'react';

/**
 * Android Back (and browser Back). Everything that can be backed out of registers a layer; one history
 * entry is kept per open layer, and Back closes the newest. With no layers, Back leaves the app.
 */
const layers: { current: () => void }[] = [];
let depth: number = typeof window === 'undefined' ? 0 : window.history.state?.backDepth || 0;
/** True while we are rewinding history ourselves, after something was closed on screen. */
let rewinding = false;
let queued = false;

function sync() {
  queued = false;
  if (rewinding) return;
  if (layers.length < depth) {
    rewinding = true;
    window.history.go(layers.length - depth);
    depth = layers.length;
  }
  while (depth < layers.length) window.history.pushState({ backDepth: ++depth }, '');
}

/** Sync once React has finished opening and closing things. */
function queueSync() {
  if (queued) return;
  queued = true;
  window.setTimeout(sync, 0);
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (e) => {
    if (rewinding) rewinding = false;
    else {
      depth = e.state?.backDepth || 0;
      layers[layers.length - 1]?.current();
    }
    // A layer that stayed open (a match asking "leave?") gets its history entry back here.
    queueSync();
  });
}

export function useBackLayer(open: boolean, onBack: () => void) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!open) return;
    layers.push(ref);
    queueSync();
    return () => {
      layers.splice(layers.indexOf(ref), 1);
      queueSync();
    };
  }, [open]);
}
