// Narrow desktop windows and tablets keep mouse-sized controls. Do not use
// SiYuan's frontend mode here: phones can also load the desktop website.
export function phoneControlsMedia(ua: string): string {
  const phone = /\biPhone\b|\biPod\b|\bAndroid\b.*\bMobile\b|\bWindows Phone\b/i.test(ua)
    && !/\biPad\b|\bTablet\b|\bElectron\//i.test(ua);
  return phone ? "(pointer: coarse) and (max-width: 600px)" : "not all";
}

export const phoneTouchMedia = phoneControlsMedia(globalThis.navigator?.userAgent ?? "");
