import { hasMessage, t } from "../i18n/index.ts";

export function exportFailureDetail(reason: unknown): string {
  const error = reason instanceof Error ? reason : null;
  const code = error && "code" in error && typeof error.code === "string" ? error.code : "";
  const message = (error?.message ?? (typeof reason === "string" ? reason : "")).trim();
  const key = code && hasMessage(`export.reason.${code}`) ? code : message;
  if (hasMessage(`export.reason.${key}`)) return t(`export.reason.${key}`);
  if (/^(unknown|undefined|null|\[object Object\])?$/i.test(message)) return t("export.reason.export-failed");
  return message.replace(/\s+/g, " ").slice(0, 200);
}
