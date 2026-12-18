import { motionDuration } from "./motion.ts";

// Keep the editor's first-frame character measurements free of scale distortion.
export function animatePanelIn(element: Element, id: string): Animation {
  const animation = element.animate([
    { opacity: 0, transform: "translateY(6px)" },
    { opacity: 1, transform: "translateY(0)" },
  ], { duration: motionDuration(180, element.ownerDocument?.defaultView), easing: "cubic-bezier(.2,0,0,1)" });
  animation.id = id;
  return animation;
}

export function animatePanelOut(element: Element, id: string,
  start: Keyframe = { opacity: 1, transform: "translateY(0) scale(1)" }): Animation {
  const animation = element.animate([
    start,
    { opacity: 0, transform: "translateY(4px) scale(.985)" },
  ], { duration: motionDuration(140, element.ownerDocument?.defaultView), easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
  animation.id = id;
  return animation;
}

/** Animate between committed layouts, without scaling text or replacing the
 * entrance transform. Native pointer resizing must never use this path. */
export function animatePanelLayout(element: HTMLElement, from: {top: number; height: number}, closing = false) {
  const duration = motionDuration(closing ? 140 : 180, element.ownerDocument.defaultView);
  if (!duration || typeof element.animate !== "function") return;
  const height = element.offsetHeight;
  const dy = from.top - element.offsetTop;
  if (!dy && height === from.height) return;
  try {
    const animation = element.animate([
      { translate: "0 " + dy + "px", height: from.height + "px", maxHeight: from.height + "px" },
      { translate: "0 0", height: height + "px", maxHeight: height + "px" },
    ], {duration, easing: "cubic-bezier(.2,0,0,1)"});
    animation.id = "typst-panel-layout";
    return animation;
  } catch { return; }
}

/** Keep at most one inert exit per popup kind. Refreshing candidates skips motion. */
export function panelPopupMotion(id: string) {
  let entrance: Animation | undefined;
  let finishExit: (() => void) | undefined;
  const enabled = (el: HTMLElement) => typeof el.animate === "function" &&
    motionDuration(1, el.ownerDocument.defaultView) > 0;
  function reset() {
    finishExit?.();
    entrance?.cancel();
    entrance = undefined;
  }
  return {
    reset,
    open(el: HTMLElement) {
      reset();
      if (enabled(el)) {
        try { entrance = animatePanelIn(el, id + "-open"); } catch { /* Optional. */ }
      }
    },
    close(el: HTMLElement, remove: () => void, immediate = false) {
      const win = el.ownerDocument.defaultView;
      if (!win || immediate || !enabled(el)) { reset(); remove(); return; }
      el.inert = true;
      el.setAttribute("aria-hidden", "true");
      el.removeAttribute("role");
      el.style.pointerEvents = "none";
      try {
        const { opacity, transform } = win.getComputedStyle(el);
        reset();
        const exit = animatePanelOut(el, id + "-close", { opacity, transform });
        const finish = () => {
          if (finishExit !== finish) return;
          finishExit = undefined;
          win.clearTimeout(timer);
          exit.onfinish = null;
          exit.cancel();
          remove();
        };
        const timer = win.setTimeout(finish, motionDuration(140, win) + 80);
        finishExit = exit.onfinish = finish;
      } catch { remove(); }
    },
  };
}
