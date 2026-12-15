import { tagSettings } from "./tag-settings.mjs";
import { pdfNavigation } from "./pdf-navigation.mjs";
import { copilotChat } from "./copilot.mjs";
import { draftEditing, draftLifecycle, draftCompletion, draftSnippets, snippetBindings, snippetDeadline } from "./draft.mjs";
import { historyDraft, historyBrowser, inlineRecovery } from "./history.mjs";
import { editorColors, preferences, toolbar } from "./settings.mjs";
import { setLocaleForTesting } from "../../../src/i18n/index.ts";
import { shortcuts } from "./input.mjs";
import { exportMenu } from "./export.mjs";

setLocaleForTesting("zh_CN");
let current;
const fail = error => {
  document.title = current + " failed: " + (error?.stack || error);
};
window.onerror = (_, __, ___, ____, error) => fail(error);
window.onunhandledrejection = event => fail(event.reason);

async function run(workflows) {
  for (current of Object.keys(workflows)) {
    await workflows[current]();
    document.body.replaceChildren();
    if (document.title) return;
  }
  document.title = "PASS " + Object.keys(workflows).join(", ");
}
run({
  tagSettings, pdfNavigation, copilotChat, shortcuts, exportMenu, editorColors, preferences, toolbar,
  historyDraft, historyBrowser, inlineRecovery,
  draftLifecycle, draftEditing, draftCompletion, draftSnippets,
  snippetBindings, snippetDeadline,
}).catch(fail);
