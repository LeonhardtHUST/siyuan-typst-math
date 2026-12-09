/**
 * E2-06 的宿主侧动作：下载、位图栅格化（PNG/WebP）、剪贴板复制（含**明确降级**）。
 *
 * 这一层把 DOM 依赖全部注入，纯逻辑部分可测：
 *   - `triggerDownload`：用 `<a download>` + blob URL，完成后释放 URL（不泄漏）。
 *   - `rasterizePng`：Image + canvas 把独立 SVG 画成 PNG（或 WebP）；不可用时返回 null，由调用方处理。
 *   - `copyToClipboard`：优先 `navigator.clipboard.write`，不可用返回 `unsupported`，
 *     调用方据此提示"已改为下载文件"——这就是验收要的「剪贴板受限有明确降级」。
 */

export type DownloadDeps = {
  readonly createObjectUrl: (blob: Blob) => string;
  readonly revokeObjectUrl: (url: string) => void;
  readonly createAnchor: () => {
    href: string;
    download: string;
    click: () => void;
    remove?: () => void;
  };
  readonly appendToBody: (anchor: { remove?: () => void }) => void;
};

export type DownloadResult = { readonly ok: true; readonly fileName: string } | { readonly ok: false; readonly reason: string };

/** 触发一次文件下载；无论成功失败都会释放 object URL。 */
export const triggerDownload = (
  content: Blob,
  fileName: string,
  deps: DownloadDeps,
): DownloadResult => {
  if (typeof fileName !== "string" || fileName.length === 0) {
    return { ok: false, reason: "empty-file-name" };
  }
  let url: string | null = null;
  try {
    url = deps.createObjectUrl(content);
    const anchor = deps.createAnchor();
    anchor.href = url;
    anchor.download = fileName;
    try {
      deps.appendToBody(anchor);
      anchor.click();
    } catch (error) {
      try {
        anchor.remove?.();
      } catch {
        // 清理失败不能覆盖 append/click 的原始错误。
      }
      throw error;
    }
    anchor.remove?.();
    return { ok: true, fileName };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  } finally {
    if (url !== null) {
      try {
        deps.revokeObjectUrl(url);
      } catch {
        // 释放失败不影响下载本身
      }
    }
  }
};

export type RasterizeDeps = {
  readonly createImage: () => {
    src: string;
    onload: (() => void) | null;
    onerror: ((error: unknown) => void) | null;
    width: number;
    height: number;
  };
  readonly createCanvas: () => {
    width: number;
    height: number;
    getContext: (type: "2d") => {
      fillStyle: string;
      fillRect: (x: number, y: number, w: number, h: number) => void;
      drawImage: (image: unknown, x: number, y: number, w: number, h: number) => void;
    } | null;
    toBlob: (callback: (blob: Blob | null) => void, type: string) => void;
  };
  readonly createBlobUrl: (blob: Blob) => string;
  /** 释放 blob URL；不提供就视为调用方自己管理（默认仍会尝试释放）。 */
  readonly revokeBlobUrl?: (url: string) => void;
};

export type RasterizeOptions = {
  readonly width: number;
  readonly height: number;
  /** 背景色；null 表示透明（PNG 支持 alpha）。 */
  readonly background?: string | null;
  /**
   * 编码 MIME，默认 `image/png`。
   *
   * `image/webp` 需要浏览器支持：若编码器忽略请求退回 PNG，本函数返回 `null`，
   * 由调用方明确提示“不支持”，**绝不把 PNG 当 WebP 交付**。
   */
  readonly mime?: "image/png" | "image/webp";
};

/**
 * 把独立 SVG 栅格化为位图（默认 PNG，可请求 WebP）。
 * 尺寸非法、解码失败、无 2D 上下文、编码返回空/类型与请求不符或适配器同步抛错时返回 `null`，由调用方处理。
 * 若适配器未抛错，但解码或编码回调始终未触发，则继续等待。
 */
export const rasterizePng = async (
  svgText: string,
  options: RasterizeOptions,
  deps: RasterizeDeps,
): Promise<Blob | null> => {
  if (!Number.isFinite(options.width) || !Number.isFinite(options.height) || options.width <= 0 || options.height <= 0) {
    return null;
  }
  const mime = options.mime ?? "image/png";
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  // Bound decoded surface memory before allocating the DOM canvas.
  if (width > 8192 || height > 8192 || width * height > 16_777_216) return null;
  try {
    const canvas = deps.createCanvas();
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context === null) return null;

    const image = deps.createImage();
    const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
    const url = deps.createBlobUrl(svgBlob);
    let loaded: boolean;
    try {
      loaded = await new Promise<boolean>((resolve) => {
        image.onload = () => resolve(true);
        image.onerror = () => resolve(false);
        image.src = url;
      });
    } finally {
      // URL 仅用于解码；即使设置图片来源时抛错，也在绘制前尝试释放。
      try {
        deps.revokeBlobUrl?.(url);
      } catch {
        // 释放失败不影响导出结果
      }
    }
    if (!loaded) return null;

    if (typeof options.background === "string" && options.background.trim().length > 0) {
      context.fillStyle = options.background.trim();
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    return await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), mime);
    }).then((blob) => {
      // 浏览器可能忽略 image/webp 退回 PNG：只有实际类型与请求一致才算成功。
      if (blob === null || blob.type !== mime) return null;
      return blob;
    });
  } catch {
    return null;
  }
};

export type ClipboardWrite = (items: { readonly svg?: string; readonly png?: Blob }) => Promise<boolean>;

export type CopyOutcome =
  | { readonly status: "copied"; readonly kind: "svg" | "png" }
  | { readonly status: "unsupported"; readonly reason: string };

/**
 * 复制到剪贴板：PNG 优先（多数编辑器更认），失败再试 SVG 文本。
 * 两者都不行就返回 `unsupported`，由调用方明确提示改为下载——绝不静默失败。
 */
export const copyToClipboard = async (
  write: ClipboardWrite | null,
  items: { readonly svg: string; readonly png?: Blob },
): Promise<CopyOutcome> => {
  if (write === null) {
    return { status: "unsupported", reason: "clipboard-unavailable" };
  }
  if (items.png !== undefined) {
    try {
      if (await write({ png: items.png })) return { status: "copied", kind: "png" };
    } catch {
      // 继续尝试 SVG
    }
  }
  try {
    if (await write({ svg: items.svg })) return { status: "copied", kind: "svg" };
  } catch (error) {
    return { status: "unsupported", reason: error instanceof Error ? error.message : String(error) };
  }
  return { status: "unsupported", reason: "write-rejected" };
};

export type SaveToAssetsDeps = {
  /** 上传 PNG 到宿主资源库；失败抛错或返回 ok:false。 */
  readonly upload: (fileName: string, png: Blob) => Promise<{ readonly ok: true; readonly path: string } | { readonly ok: false; readonly reason: string }>;
  /** 把资源作为图片插入到指定块之后；displayWidth 给出应显示的 CSS 宽度（px）。 */
  readonly insertImage: (blockId: string, assetPath: string, displayWidth: number | null) => Promise<void>;
};

export type SaveToAssetsOutcome =
  | { readonly status: "inserted"; readonly path: string }
  /** 上传成功但插入失败：**源文件仍在**，把路径交回给用户手动插入（"资源失败不丢源"）。 */
  | { readonly status: "uploaded-not-inserted"; readonly path: string; readonly reason: string }
  | { readonly status: "upload-failed"; readonly reason: string };

/**
 * 保存为资源并插入。三条硬规则：
 *   1. 上传失败 → `upload-failed`，不谎称成功；
 *   2. 上传成功但插入失败 → `uploaded-not-inserted` 并带回路径，用户可手动插入（不丢源）；
 *   3. 只有两步都成功才是 `inserted`。
 */
export const savePngToAssets = async (
  items: {
    readonly fileName: string;
    readonly png: Blob;
    readonly blockId: string;
    /** 公式在屏幕上的宽度（CSS px）；给了就写进图片宽度，避免显示成 3 倍大。 */
    readonly displayWidth?: number | null;
  },
  deps: SaveToAssetsDeps,
): Promise<SaveToAssetsOutcome> => {
  if (typeof items.blockId !== "string" || items.blockId.length === 0) {
    return { status: "upload-failed", reason: "empty-block-id" };
  }
  let uploaded: { ok: true; path: string } | { ok: false; reason: string };
  try {
    uploaded = await deps.upload(items.fileName, items.png);
  } catch (error) {
    return { status: "upload-failed", reason: error instanceof Error ? error.message : String(error) };
  }
  if (uploaded.ok === false) {
    return { status: "upload-failed", reason: uploaded.reason };
  }
  try {
    const width = typeof items.displayWidth === "number" && Number.isFinite(items.displayWidth) && items.displayWidth > 0
      ? items.displayWidth
      : null;
    await deps.insertImage(items.blockId, uploaded.path, width);
  } catch (error) {
    return {
      status: "uploaded-not-inserted",
      path: uploaded.path,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  return { status: "inserted", path: uploaded.path };
};
