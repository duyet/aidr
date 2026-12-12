import { useEffect, useRef } from "react";

export function useHorizontalScroll<
  T extends HTMLElement = HTMLDivElement,
>(): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let lastLeft: string | null = null;
    let lastRight: string | null = null;
    let frame = 0;

    const update = () => {
      frame = 0;
      const canScrollLeft = el.scrollLeft > 0;
      const canScrollRight =
        el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      const nextLeft = canScrollLeft ? "24px" : "0px";
      const nextRight = canScrollRight ? "24px" : "0px";
      if (nextLeft !== lastLeft) {
        el.style.setProperty("--fade-l", nextLeft);
        lastLeft = nextLeft;
      }
      if (nextRight !== lastRight) {
        el.style.setProperty("--fade-r", nextRight);
        lastRight = nextRight;
      }
    };

    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(update);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY && !e.deltaX) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
        schedule();
      }
    };

    update();
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("scroll", schedule, { passive: true });
    const resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(el);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("scroll", schedule);
      resizeObserver.disconnect();
    };
  }, []);

  return ref;
}
