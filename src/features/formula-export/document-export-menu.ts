import { t } from "../../i18n/index.ts";
import { runtimePluginName } from "../../typst/runtime-assets.ts";

export type DocumentExportAction = "portable-html" | "compact-zip" | "browser-print" | "direct-pdf";

type MenuItem = {
  id: string;
  label: string;
  icon?: string;
} & ({click: () => void} | {type: "submenu"; submenu: MenuItem[]});
type HostMenu = {addItem: (item: MenuItem) => void};
const ids = (suffix: string) => `${runtimePluginName}-document-export-${suffix}`;
const labels = {
  "portable-html": "export.document.portableMenu",
  "compact-zip": "export.document.compactMenu",
  "browser-print": "export.document.printMenu",
  "direct-pdf": "export.document.pdfMenu",
} as const;

/** Own only the host-provided Plugin accumulator. Never query or mutate Export DOM or another plugin's items. */
export function createDocumentExportMenuInstaller() {
  // Each stock title-menu opening is given a fresh accumulator. Duplicate delivery
  // of the same one must not add another group or invoke any export.
  const installed = new WeakSet<HostMenu>();
  return (menu: HostMenu, web: boolean, open: (action: DocumentExportAction) => void) => {
    if (installed.has(menu)) return;
    installed.add(menu);
    const item = (action: DocumentExportAction): MenuItem => ({
      id: ids(action), label: t(labels[action]), click: () => open(action),
    });
    const files = [item("portable-html"), item("compact-zip")];
    if (web) {
      menu.addItem({id: ids("group"), label: t("export.document.groupMenu"), icon: "iconDownload", type: "submenu",
        submenu: [...files, item("browser-print"), item("direct-pdf")]});
    } else {
      for (const file of files) menu.addItem(file);
    }
  };
}
