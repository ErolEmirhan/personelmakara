import { useLayoutEffect, useState } from 'react';

// VisualViewport is smaller than the layout viewport when a mobile keyboard overlays it.
export function visiblePanelHeight(panelTop, viewportHeight, viewportOffsetTop = 0) {
  return Math.max(0, Math.floor(viewportHeight + viewportOffsetTop - panelTop));
}

export function useVisiblePanelHeight(panelRef, enabled = true) {
  const [height, setHeight] = useState(null);

  useLayoutEffect(() => {
    if (!enabled) return undefined;
    const viewport = window.visualViewport;
    let frame;
    const measure = () => {
      const panel = panelRef.current;
      if (!panel) return;
      setHeight(visiblePanelHeight(
        panel.getBoundingClientRect().top,
        viewport?.height ?? window.innerHeight,
        viewport?.offsetTop ?? 0,
      ));
    };
    const scheduleMeasure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };

    measure();
    viewport?.addEventListener('resize', scheduleMeasure);
    viewport?.addEventListener('scroll', scheduleMeasure);
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('orientationchange', scheduleMeasure);
    // Recheck after the screen entrance animation settles.
    const settleTimer = window.setTimeout(scheduleMeasure, 350);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
      viewport?.removeEventListener('resize', scheduleMeasure);
      viewport?.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('orientationchange', scheduleMeasure);
    };
  }, [panelRef, enabled]);

  return enabled ? height : null;
}
