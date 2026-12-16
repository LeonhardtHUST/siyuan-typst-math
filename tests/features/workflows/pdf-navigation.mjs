import { createPortableDocumentExporter } from "../../../src/features/formula-export/document-export-pipeline.ts";
import { defaultReferenceTemplates } from "../../../src/features/equation-reference/template.ts";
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

  const other = "20261215100000-note002", remote = "20261215100000-math002";
  const foreign = '<p>Typst by Typst<sup class="footnotes-ref"><a href="#footnotes-def-1">1</a></sup></p>' +
    '<p id="' + paragraph + '" custom-typst-equation-ref="' + other + '#eq:test">See</p>' +
    '<div class="footnotes-defs-div"><ol class="footnotes-defs-ol"><li><div data-content="" data-subtype="math" ' +
    'custom-typst-equation-label="eq:test" id="' + remote + '"><div spin="1"></div></div></li></ol></div>';
  let revision = 1, stale = false, captured;
  let previewHtml = foreign, kramdown = 'Typst by (('+remote+' "Typst"))';
  const exporter = createPortableDocumentExporter({
    document, yieldToHost:async()=>{}, input:{referenceSource:async ()=>kramdown,
      snapshot:async()=>({html:previewHtml, attrs:{}, assertCurrent:async()=>{}})},
    references:{templates:()=>defaultReferenceTemplates("式 {number}"), resolve:async()=>{
      const result = {state:"resolved", documentId:other, target:{blockId:remote,label:"eq:test",number:"N"+revision,state:"unique"},
        context:{scope:"notebook", source:["Book",title], document:title, notebook:"Book", path:"/Book/"+title}};
      return new Map([[remote+"#",result],["doc:"+other+"#eq:test",result]]);
    }},
    createPlan:markup=>{
      captured = markup;
      return {prepare:()=>{throw Error("unexpected projected formula");}, assertCurrent:()=>{if (stale) ++revision;}};
    },
  });
  const file = await exporter.run(docId, "Note", "portable");
  const portable = document.createElement("template");
  check(file.blob.size > 0 && !captured.issues.length, "missing or incomplete portable export");
  portable.innerHTML = captured.parts.join("");
  const expected = "Book › "+title+" › 式 (1)";
  const linksToRemote = root => [...root.querySelectorAll('a[href="siyuan://blocks/'+remote+'"]')].filter(a=>a.textContent===expected);
  check(linksToRemote(portable.content).length===2 && !portable.content.querySelector("img") &&
    portable.content.querySelector("p").textContent==="Typst by "+expected, "portable HTML lost citations or rewrote literal text");
  const baked = await exporter.bake(docId, "Note");
  const native = transformNativeExportMath(foreign, {}, document, [], baked.references);
  portable.innerHTML = native.html;
  check(native.navigated && linksToRemote(portable.content).length===2, "native references without local formulas");
  const marker = '<sup class="footnotes-ref"><a href="#footnotes-def-1">1</a></sup>';
  const defs = foreign.slice(foreign.indexOf('<div class="footnotes-defs-div">'));
  for (const aliases of [["式","拉普拉斯公式","式"],["拉普拉斯公式","式","公式"]]) {
    kramdown = aliases.map(alias => '(('+remote+' "'+alias+'"))').join(", ");
    previewHtml = "<p>"+aliases.map(alias => alias+marker).join(", ")+"</p>"+defs;
    const mixed = await exporter.bake(docId, "Note");
    const expectedAliases = aliases.map(alias => alias === "拉普拉斯公式" ? alias : expected).join("1, ")+"1";
    portable.innerHTML = captured.parts.join("");
    check(portable.content.querySelector("p").textContent === expectedAliases, "portable export changed ordinary alias");
    const converted = transformNativeExportMath(previewHtml, {}, document, [], mixed.references);
    portable.innerHTML = converted.html;
    check(portable.content.querySelector("p").textContent === expectedAliases &&
      portable.content.querySelectorAll("sup").length === 3 && portable.content.querySelector(".footnotes-defs-div [data-subtype=math]"),
      "native export changed ordinary alias or its shared footnote");
    const ambiguous = "<p>拉普拉斯公式"+marker+"</p>"+defs;
    const untouched = transformNativeExportMath(ambiguous, {}, document, [], mixed.references);
    check(!untouched.navigated && untouched.html.includes("拉普拉斯公式"+marker), "ambiguous footnote was rewritten");
  }
  stale = true;
  let rejected = false;
  try { await exporter.bake(docId, "Note"); } catch (error) { rejected = error.code === "stale"; }
  check(rejected, "export ignored remote renumbering");
  exporter.dispose();
  const html = '<div data-type="NodeHeading" data-subtype="h2"><a href="pdf-outline://heading"> </a>Heading</div>' + text;
  const mobile = transformNativeExportMath(html, {}, document, navigation);
  check(mobile.navigated && mobile.html.includes("pdf-outline://heading"), "mobile preserves native bookmarks");
  const script = buildPreviewTransformScript({}, navigation, baked.references);
  const config = 'const buildExportConfig = (unPagedPageSize) => {return {pdfOptions: {printBackground: true,}}}';
  const page = injectPreviewTransform("<head></head><body>" + config + "</body>", script);
  check(page.includes("generateDocumentOutline:true") && !page.includes("</script><img"), "preview options and literal escaping");
  const preview = document.createElement("iframe");
  document.body.append(preview);
  try {
    const view = preview.contentWindow;
    view.process = {versions:{electron:"44"}};
    view.fetch = async () => new Response(JSON.stringify({code:0, data:{content:html+foreign.replace('id="'+paragraph+'"','id="unrelated"')}}));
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
    check(linksToRemote(root).length===1, "Electron preview lost source or aliased another paragraph");
    check([...root.querySelectorAll("nav a")].every(a => root.getElementById(a.hash.slice(1))), "native destinations");
  } finally { preview.remove(); }
}
