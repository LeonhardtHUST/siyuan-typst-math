// Keep the editor's first-frame character measurements free of scale distortion.
export function animatePanelIn(element: Element, id: string): Animation {
  const animation = element.animate([
    { opacity: 0, transform: "translateY(6px)" },
    { opacity: 1, transform: "translateY(0)" },
  ], { duration: 180, easing: "cubic-bezier(.2,0,0,1)" });
  animation.id = id;
  return animation;
}

export function animatePanelOut(element: Element, id: string,
  start: Keyframe = { opacity: 1, transform: "translateY(0) scale(1)" }): Animation {
  const animation = element.animate([
    start,
    { opacity: 0, transform: "translateY(4px) scale(.985)" },
  ], { duration: 140, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
  animation.id = id;
  return animation;
}
