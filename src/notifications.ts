import { runtimePluginName, runtimePluginVersion } from "./typst/runtime-assets.ts";
import { t } from "./i18n/index.ts";

const signature = `${runtimePluginName} ${runtimePluginVersion}`;

/** SiYuan renders notification bodies as HTML. Keep filenames and errors as text. */
export function formatNotification(message: string): string {
  const body = message.trimEnd().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return body.endsWith(signature) ? body : `${body} ${signature}`;
}

/** Never interpolate arbitrary editor failures: some include the formula or selection. */
export function editorActionNotice(reason: string): string {
  switch (reason) {
    case "completion-stale": return t("notice.completionStale");
    case "completion-unavailable": return t("notice.completionUnavailable");
    case "completion-mismatch": return t("notice.completionMismatch");
    case "wrap-failed:stale-selection": return t("notice.wrapStale");
    case "wrap-failed:focus-failed":
    case "wrap-failed:target-unavailable": return t("notice.wrapFocus");
    case "wrap-failed:value-mismatch": return t("notice.wrapMismatch");
    case "wrap-failed:exec-command-unavailable":
    case "wrap-failed:exec-command-rejected":
    case "wrap-failed:exec-command-threw": return t("notice.wrapRejected");
    default: return t("index.editorActionFailed");
  }
}
