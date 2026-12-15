import { motionDuration } from "./motion.ts";
import { animatePanelOut } from "./panel-motion.ts";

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
    const duration = motionDuration(140, panel.ownerDocument?.defaultView);
    if (!duration && !closing) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (closing) return;
    closing = true;
    try {
      animation = animatePanelOut(panel, "typst-panel-close");
      animation.onfinish = finish;
      timer = setTimeout(finish, duration + 80);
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
