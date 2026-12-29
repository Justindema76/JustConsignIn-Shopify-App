/* eslint-disable react/prop-types */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// A text box as tall as its text, so there's nothing to scroll inside it.
// rows is the smallest it gets.
export default function GrowingTextarea({ value, style, ...props }) {
  const box = useRef(null);
  const fit = useCallback(() => {
    const area = box.current;
    if (!area?.offsetWidth) return;
    // The wrapper keeps its height while measuring, so the page can't jump.
    const holder = area.parentElement;
    holder.style.minHeight = `${holder.offsetHeight}px`;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
    holder.style.minHeight = '';
  }, []);

  useBeforePaint(fit, [fit, value]);
  // Lines wrap differently when the width changes or a closed section opens.
  useEffect(() => {
    let width = 0;
    const watch = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return;
      width = entry.contentRect.width;
      fit();
    });
    watch.observe(box.current.parentElement);
    document.fonts?.ready.then(fit);
    return () => watch.disconnect();
  }, [fit]);

  return <div><textarea ref={box} value={value} style={{ ...style, overflow: 'hidden', resize: 'none' }} {...props} /></div>;
}
