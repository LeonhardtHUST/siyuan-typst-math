export type SiYuanFrontend = "desktop" | "desktop-window" | "browser-desktop" | "mobile" | "browser-mobile";

function parseFrontend(value: unknown): SiYuanFrontend | undefined {
  switch (value) {
    case "desktop": case "desktop-window": case "browser-desktop": case "mobile": case "browser-mobile":
      return value;
    default:
      return undefined;
  }
}

/** Prefer the initialized UI marker, not user-agent or the kernel's operating system. */
export function readHostFrontend(
  root: Pick<Element, "getAttribute"> | null | undefined,
  getFrontend?: () => unknown,
): SiYuanFrontend | undefined {
  const declared = parseFrontend(root?.getAttribute?.("data-frontend"));
  if (declared !== undefined) return declared;
  try { return parseFrontend(getFrontend?.()); }
  catch { return undefined; }
}

export function isMobileFrontend(frontend: SiYuanFrontend | undefined): boolean {
  return frontend === "mobile" || frontend === "browser-mobile";
}

/** Match the stock menu's container and print bridge, including the app's desktop layout. Do not invoke the bridge. */
export function hasNativeMobilePrint(target: unknown): boolean {
  if (target === null || typeof target !== "object") return false;
  const host = target as {
    siyuan?: { config?: { system?: { container?: unknown } } };
    JSAndroid?: { print?: unknown };
    webkit?: { messageHandlers?: { print?: { postMessage?: unknown } } };
  };
  try {
    switch (host.siyuan?.config?.system?.container) {
      case "android": return typeof host.JSAndroid?.print === "function";
      case "ios": return typeof host.webkit?.messageHandlers?.print?.postMessage === "function";
      default: return false;
    }
  } catch { return false; }
}
