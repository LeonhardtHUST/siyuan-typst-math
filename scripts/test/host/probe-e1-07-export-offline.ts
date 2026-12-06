// Browser fixture only: exercises production serialization with known SVG shapes.
import { createDocumentExportRunner, FormulaExportFailure } from '../../../src/features/formula-export/document-export-job.ts';
import { packageDocumentExport } from '../../../src/features/formula-export/document-export-files.ts';
import { captureDocumentMarkup } from '../../../src/features/formula-export/document-export-host.ts';
import { nativeDocumentExportInput } from '../../../src/features/formula-export/document-export-input.ts';
import { createPortableDocumentExporter } from '../../../src/features/formula-export/document-export-pipeline.ts';
import { sanitizeSvg } from '../../../src/renderer/svg-sanitizer.ts';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwrzj4HwAEygJw010K9QAAAABJRU5ErkJggg==';
const keyShape = (large: boolean) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 20" width="24" height="20"><defs><path id="glyph" d="M1 1h${large?20:8}v16H1z" /></defs><use href="#glyph" fill="${large?'#345516':'#143961'}"/>${'<path d="M2 2v1h1v-1z" fill="#3b465e"/>'.repeat(32)}</svg>`;
const snapshotSource = `<h1>Portable proof &amp; 数学</h1><table><tbody><tr><td>${Array.from({length:128}, (_,i)=>
  `<span data-subtype="math" data-type="inline-math" data-content="${i%2===0?'alpha+beta':'gamma-delta'}"></span>`).join(' ')}</td></tr></tbody></table>
<p><span data-subtype="math" data-type="inline-math" data-content="failed &lt;&amp;&gt;"></span></p>
<p><span data-subtype="math" data-type="inline-math" data-content="katex-valid"></span> <span data-subtype="math" data-type="inline-math" data-content="katex-unsafe"></span></p>
<p>Document attachment: <img src="assets/sample.png" alt="one pixel"></p>`;
const encode = async (blob:Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let out = '';
  for(let offset=0;offset<bytes.length;offset+=12_288) {
    out += btoa(String.fromCharCode(...bytes.subarray(offset,offset+12_288)));
  }
  return out;
};
async function exercisePublicationFence() {
  const actual = Uint8Array.from(atob(png), c=>c.charCodeAt(0));
  let change = false, read = 0, preview = 0;
  const input = nativeDocumentExportInput(async (path)=>{
    if (path === '/api/export/preview') return Response.json({code:0,data:{html:(++preview%2===0 ? '<p><img alt="raster" src="assets/sample.png"/></p>' : '<p><img src="assets/sample.png" alt="raster"/></p>')+'<span data-subtype="math"></span>'}});
    if (path === '/api/attr/getBlockAttrs') return Response.json({code:0,data:{}});
    if (path !== '/assets/sample.png') throw new Error('Unexpected fixture route');
    const bytes = new Uint8Array(actual);
    if (++read % 2 === 0 && change) bytes[bytes.length-1] ^= 1;
    return new Response(bytes,{headers:{'content-type':'image/png'}});
  });
  const exporter=createPortableDocumentExporter({document,input,createPlan:()=>({prepare(){throw new Error('Missing source must not render');}}),
    yieldToHost:()=>new Promise(resolve=>setTimeout(resolve,0))});
  const stages:string[]=[];
  const first=await exporter.run('20261129123456-abcdefg','Fence','portable',p=>stages.push(p.stage));
  change=true;
  let stale:string|null=null;
  try { await exporter.run('20261129123456-abcdefg','Fence','portable'); }
  catch(error) { stale = error instanceof FormulaExportFailure ? error.code : 'unexpected'; }
  exporter.dispose();
  return {stages,read,stale,report:first.report};
}
async function exerciseRasterHeaders(signal: AbortSignal) {
  const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('fixture context');
  ctx.fillStyle='#2f4f6f';ctx.fillRect(0,0,2,2);
  const [jpeg,webp]=await Promise.all((['image/jpeg','image/webp'] as const).map(mime=>new Promise<Blob>((resolve,reject)=>
    canvas.toBlob(blob=>blob && blob.type===mime ? resolve(blob) : reject(new Error('fixture raster codec')),mime))));
  const capture=captureDocumentMarkup(document,'<img src="assets/a.jpg"><img src="assets/b.webp">',{docId:'raster-fixture',title:'Raster test'});
  const runner=createDocumentExportRunner();
  try {
    const rendered=await runner.run(capture.snapshot,{signal,prepare(){throw new Error('No formulas');}});
    const packaged=await packageDocumentExport(capture,rendered,{signal,format:'portable',async loadAsset(path){
      const b=path.endsWith('jpg')?jpeg:webp;
      return {mime:path.endsWith('jpg')?'image/jpeg':'image/webp',bytes:new Uint8Array(await b.arrayBuffer())};
    }});
    const html=await packaged.blob.text();
    return {failures:packaged.report.failures,encoded:['jpeg','webp'].filter(mime=>html.includes(`data:image/${mime};base64,`))};
  } finally {runner.clear();}
}
export async function runOfflineFixture() {
  const controller = new AbortController();
  const {signal} = controller;
  const captured = captureDocumentMarkup(document, snapshotSource,{docId:'e107-fixture',title:'E1-07 Portable 研究'});
  const runner = createDocumentExportRunner();
  const result = await runner.run(captured.snapshot, {signal,prepare:({source})=>{
    const key = JSON.stringify({engine:'known svg shape',source,theme:'fixed'});
    return {key, async render(){
      if (source.startsWith('failed')) throw new FormulaExportFailure('compile');
      if (source==='katex-valid') return {mathml:'<span class="katex"><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mfrac><mi>α</mi><mi>β</mi></mfrac><annotation encoding="application/x-tex">\\frac{α}{β}</annotation></semantics></math></span>'};
      if (source==='katex-unsafe') return {mathml:'<math><mtext><img src="https://export-control.invalid/discard.png" onerror="alert(1)"></mtext></math>'};
      const stage = sanitizeSvg(keyShape(source.includes('gamma')).replace('<defs>', '<style>path{fill:red}</style><defs>'),{themeStyle:'none'});
      if (!stage.ok || stage.removedElements!==1 || stage.svg.includes('<style')) throw new Error('first-pass style guard');
      return {svg:stage.svg,width:24,height:20,baselineEm:-0.2};
    }};
  }});
  const loadAsset = async (path:string)=>path === 'assets/sample.png' ?
    {mime:'image/png' as const,bytes:Uint8Array.from(atob(png), c=>c.charCodeAt(0))}:null;
  const portable = await packageDocumentExport(captured,result,{signal,format:'portable',loadAsset});
  const compact = await packageDocumentExport(captured,result,{signal,format:'compact',loadAsset});
  return { portalFence:await exercisePublicationFence(),rasterDecodes:await exerciseRasterHeaders(signal),portable: await encode(portable.blob), compact: await encode(compact.blob),
    portableReport:portable.report, compactReport:compact.report, captured:{ formulas:captured.snapshot.formulas.length,
      assets:captured.assets.length, issues:captured.issues } };
}
Object.assign(globalThis,{ __runE107OfflineFixture: runOfflineFixture });
