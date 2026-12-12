// 思源会复用面板。即使旧按钮已脱离文档，点击仍会冒泡到旧标题栏并关闭当前公式。
export function installPanelCloseAnimation(panel: Element, button: HTMLElement): () => void {
  let animation: Animation | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closing = false;
  let disposed = false;

  const finish = (): void => {
    if (disposed || !closing) return;
    closing = false;
    clearTimeout(timer);
    button.removeEventListener("click", onClick, true);
    // 等本次捕获结束再交给宿主，保留透明终帧直到面板清理。
    timer = setTimeout(() => {
      if (!disposed && panel.isConnected && panel.contains(button) && !panel.classList.contains("fn__none")) {
        button.click();
      }
    }, 0);
  };

  const onClick = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (closing) return;
    closing = true;
    try {
      animation = panel.animate([
        { opacity: 1, transform: "translateY(0) scale(1)" },
        { opacity: 0, transform: "translateY(4px) scale(.985)" },
      ], { duration: 140, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
      animation.id = "typst-panel-close";
      animation.onfinish = finish;
      timer = setTimeout(finish, 220);
    } catch { finish(); }
  };

  button.addEventListener("click", onClick, true);
  return () => {
    disposed = true;
    clearTimeout(timer);
    button.removeEventListener("click", onClick, true);
    if (animation) {
      animation.onfinish = null;
      animation.cancel();
    }
  };
}
