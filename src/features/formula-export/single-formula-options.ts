export type FormulaPngScale = 1 | 2 | 3 | 4;
export type FormulaPngBackground = "transparent" | "white" | "theme";
export type FormulaPngOptions = Readonly<{ scale: FormulaPngScale; background: FormulaPngBackground }>;

export function readFormulaPngOptions(scale: string, background: string): FormulaPngOptions | null {
  if (!/^[1-4]$/.test(scale) || (background !== "transparent" && background !== "white" && background !== "theme")) return null;
  return {scale:Number(scale) as FormulaPngScale,background};
}

/** Start clipboard.write while the caller still has transient user activation. */
export function copyFormulaPng(
  write: ((png: Promise<Blob>) => Promise<void>) | null,
  prepare: () => Promise<Blob | null>,
): Promise<"copied" | "clipboard-unavailable" | "png-unavailable"> {
  if (write === null) return Promise.resolve("clipboard-unavailable");
  let unavailable = false;
  const pending = Promise.resolve().then(prepare).then(blob => {
    if (!(blob instanceof Blob) || blob.type !== "image/png" || blob.size === 0) throw Error("PNG not available");
    return blob;
  }).catch(error => { unavailable = true; throw error; });
  // ClipboardItem construction itself may reject before it subscribes to the PNG.
  void pending.catch(() => {});
  try {
    return Promise.resolve(write(pending)).then(
      () => "copied",
      () => unavailable ? "png-unavailable" : "clipboard-unavailable",
    );
  } catch { return Promise.resolve("clipboard-unavailable"); }
}

/** The writable destination is an upload receipt for this exact PNG, not arbitrary Markdown. */
export function uploadedFormulaPngPath(body: unknown, requestedName: string): string | null {
  if (typeof body !== "object" || body === null || !/^typst-formula-[0-9a-f]{8}\.png$/.test(requestedName)) return null;
  const receipt = body as {code?:unknown;data?:{succMap?:Record<string,unknown>}};
  if (receipt.code !== 0 || !Object.prototype.hasOwnProperty.call(receipt.data?.succMap ?? {},requestedName)) return null;
  const path = receipt.data?.succMap?.[requestedName];
  return typeof path === "string" && /^assets\/[a-zA-Z0-9_-]+\.png$/i.test(path) && path.length <= 255 ? path : null;
}
