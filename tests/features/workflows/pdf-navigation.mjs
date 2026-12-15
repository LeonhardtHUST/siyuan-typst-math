import { captureDocumentMarkup } from "../../../src/features/formula-export/document-export-host.ts";
import { packageDocumentExport } from "../../../src/features/formula-export/document-export-files.ts";
import { prepareBrowserPrintFrame } from "../../../src/features/formula-export/browser-print-frame.ts";
import { prepareNotePdfSource, readGeneratedNotePdf } from "../../../src/features/formula-export/note-pdf-source.ts";
import { buildPreviewTransformScript, injectPreviewTransform } from "../../../src/features/native-export/preview-transform.ts";
import { transformNativeExportMath } from "../../../src/features/native-export/export-math-transform.ts";

export async function pdfNavigation() {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const docId = "20261215100000-note001", paragraph = "20261215100000-body001", math = "20261215100000-math001";
  const title = '定理 1.1 </script><img src=fail> #panic("not code")';
  const navigation = [
    {kind:"tag", blockId:paragraph, title},
    {kind:"equation", blockId:math, title:"式 (1)", line:0},
    {kind:"equation", blockId:math, title:"式 (2)", line:2},
    {kind:"tag", blockId:"not-exported", title:"Missing"},
  ];
  const text = '<p id="' + paragraph + '">Hello</p><div data-node-id="' + math + '" data-subtype="math" data-content="x"></div>';
  const capture = captureDocumentMarkup(document, "<h1>Heading</h1>" + text, {docId,title:"Heading"});
  const {snapshot} = capture;
  const signal = new AbortController().signal;
  const artifact = await packageDocumentExport(capture, {snapshot, rows:snapshot.formulas.map(formula => ({formula, imageKey:null})),
    images:[], failures:[], stats:{reused:0, rendered:0}}, {navigation, signal, format:"portable"});
  const input = await prepareNotePdfSource(document, artifact, signal);
  const {source} = readGeneratedNotePdf(input);
  check(source.includes('#heading(level: 1)[#text("Heading")]') &&
    source.split("#heading(level: 7)").length === 4 && !source.includes("Missing"), "PDF outline scope");
  check(!source.replace(/"(?:[^"\\]|\\.)*"/g, '""').includes("#panic"), "Typst literal");
  const frame = await prepareBrowserPrintFrame({document, artifact, signal});
  try {
    const print = document.querySelector("[data-typst-browser-print-frame]").contentDocument;
    const links = [...print.querySelectorAll("nav a")];
    check(links.length === 3 && links[0].textContent === title &&
      links.every(a => a.href.startsWith("about:srcdoc#") && print.getElementById(a.hash.slice(1))), "local print links");
  } finally { frame.dispose(); }

  const html = '<div data-type="NodeHeading" data-subtype="h2"><a href="pdf-outline://heading"> </a>Heading</div>' + text;
  const mobile = transformNativeExportMath(html, {}, document, navigation);
  check(mobile.navigated && mobile.html.includes("pdf-outline://heading"), "mobile preserves native bookmarks");
  const script = buildPreviewTransformScript({}, navigation);
  const config = 'const buildExportConfig = (unPagedPageSize) => {return {pdfOptions: {printBackground: true,}}}';
  const page = injectPreviewTransform("<head></head><body>" + config + "</body>", script);
  check(page.includes("generateDocumentOutline:true") && !page.includes("</script><img"), "preview options and literal escaping");
  const preview = document.createElement("iframe");
  document.body.append(preview);
  try {
    const view = preview.contentWindow;
    view.process = {versions:{electron:"44"}};
    view.fetch = async () => new Response(JSON.stringify({code:0, data:{content:html}}));
    const injection = view.document.createElement("script");
    injection.textContent = page.slice(page.indexOf("<script>") + 8, page.indexOf("</script>"));
    view.document.head.append(injection);
    // Use a synthetic URL with the same opaque origin as the empty iframe.
    const reply = await view.fetch("test:///api/export/exportPreviewHTML", {method:"POST"});
    const result = document.createElement("template");
    result.innerHTML = (await reply.json()).data.content;
    const root = result.content;
    check(root.querySelectorAll('[role="heading"]').length === 4 &&
      root.querySelector("nav a")?.textContent === title && !root.querySelector('img,a[href^="pdf-outline:"]'), "native headings");
    check([...root.querySelectorAll("nav a")].every(a => root.getElementById(a.hash.slice(1))), "native destinations");
  } finally { preview.remove(); }
}
