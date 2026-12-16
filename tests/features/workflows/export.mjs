import { installFormulaPanelExport } from "../../../src/features/formula-export/export-menu.ts";
import { t } from "../../../src/i18n/index.ts";
import { check, key, tick } from "./events.mjs";

export async function exportMenu() {
  const panel = document.body;
  const runs = [], reports = [];
  let formats = [], opened = 0, hostClicks = 0, failure;
  const options = {
    document, panel, resolveFormats: () => formats,
    onMenuOpen: () => opened++,
    async run(format) {
      runs.push(format);
      if (failure instanceof Error) throw failure;
      return failure ? { ok: false, reason: failure } : { ok: true };
    },
    report: (message, kind) => reports.push({ message, kind }),
  };
  const absent = installFormulaPanelExport(options);
  absent.refresh();
  absent.dispose();
  panel.innerHTML = '<button data-type="export" title="original" aria-label="original" style="position:fixed;right:0;bottom:0">Export</button>';
  const button = panel.firstChild;
  button.onclick = () => hostClicks++;
  const handle = installFormulaPanelExport(options);
  check(button.title === "original" && button.ariaDisabled === "true", "no formats");
  formats = ["png"];
  handle.refresh();
  check(button.title === "导出为 PNG" && button.ariaLabel === button.title && !button.ariaDisabled, "single format");
  button.click();
  await tick();
  check(!opened && !hostClicks && runs.join() === "png" && reports[0].kind === "info" &&
    reports[0].message === t("export.done", { format: "PNG" }), "native click not intercepted");
  for (const reason of ["disk-full", Error("encode-crashed")]) {
    failure = reason;
    button.click();
    await tick();
    const report = reports.at(-1);
    check(report.kind === "error" && report.message.includes(failure.message ?? failure), "failed export");
  }
  failure = undefined;
  formats = ["webp", "svg", "png", "svg"];
  handle.refresh();
  const menu = () => document.querySelector('[role="menu"]');
  const items = () => [...menu().querySelectorAll('[role="menuitem"]')];
  button.click();
  check(button.ariaExpanded === "true" && button.ariaHasPopup === "menu", "menu trigger state");
  const bounds = menu().getBoundingClientRect();
  check(button.title === "导出" && handle.menuOpen() && opened === 1, "multi-format menu");
  check(menu().style.position === "fixed" && bounds.right <= innerWidth && bounds.top >= 0 &&
    menu().offsetTop + menu().offsetHeight <= button.getBoundingClientRect().top, "menu outside viewport");
  check(items().map(item => item.textContent).join() === "导出为 SVG,导出为 PNG,导出为 WebP", "labels and order");
  check(document.activeElement === items()[0] && !items()[2].ariaDisabled, "initial focus or WebP detection");
  items()[1].click();
  check(!menu() && button.ariaExpanded === "false" && runs.at(-1) === "png", "select item");
  button.click();
  button.style.bottom = "50%";
  window.dispatchEvent(new Event("resize"));
  check(menu().getBoundingClientRect().top >= button.getBoundingClientRect().bottom, "menu follows anchor");
  button.style.bottom = "0";
  const outside = document.createElement("input");
  panel.append(outside);
  outside.focus();
  check(!menu() && !key(outside, "ArrowDown"), "menu captured typing after focus moved");
  outside.click();
  check(!menu() && document.activeElement === outside, "outside input lost focus");
  outside.remove();
  for (const close of [() => key(document, "Escape"), () => panel.click(), () => !key(document.activeElement, "Tab")]) {
    button.click();
    check(close() !== false && !menu() && document.activeElement === button, "dismiss and restore focus");
  }
  for (const [target, activate] of [[document, " "], [null, "Enter"]]) {
    button.click();
    key(target ?? document.activeElement, "ArrowUp");
    check(document.activeElement === items()[2], "up wraps");
    key(target ?? document.activeElement, "ArrowDown");
    check(document.activeElement === items()[0], "down wraps");
    key(target ?? document.activeElement, activate);
    check(!menu() && runs.at(-1) === "svg", "keyboard export");
  }
  document.documentElement.style.setProperty("--typst-motion-factor", "0");
  button.click();
  handle.refresh();
  check(!document.querySelector("[data-typst-export-format]"), "motion disabled should remove immediately");
  document.documentElement.style.removeProperty("--typst-motion-factor");
  check(!menu(), "refresh leaked menu");
  button.title = "host changed";
  handle.dispose();
  handle.dispose();
  button.click();
  check(button.title === "host changed" && button.ariaLabel === "original" && hostClicks === 1, "dispose restores host");
  await tick();

  const unsupported = installFormulaPanelExport({ ...options, supportsWebp: () => false });
  button.click();
  const webp = items()[2];
  const count = runs.length;
  webp.click();
  check(webp.ariaDisabled === "true" && webp.title.includes("WebP") && runs.length === count, "unsupported WebP");
  key(document, "ArrowUp");
  check(document.activeElement === items()[1], "skip disabled WebP");
  failure = "no-output";
  items()[0].click();
  await tick();
  check(!menu() && reports.at(-1).message === t("export.failed", { reason: failure }), "menu error");
  button.click();
  unsupported.dispose();
  check(!menu() && !document.querySelector("[data-typst-export-format]"), "dispose leaked menu");

  formats = ["png"];
  const fallback = installFormulaPanelExport({ ...options, report: undefined });
  const warn = console.warn;
  const warnings = [];
  console.warn = message => warnings.push(message);
  try {
    button.click();
    await tick();
    check(warnings.length === 1 && warnings[0].includes(failure), "missing reporter fallback");
  } finally {
    console.warn = warn;
    fallback.dispose();
  }
}
