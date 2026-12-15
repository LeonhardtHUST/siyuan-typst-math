import test from 'node:test';
import assert from 'node:assert/strict';
import { captureExportSnapshot } from '../../../src/features/formula-export/document-export-job.ts';
import { isSerializedPortableImageSource, packageDocumentExport, portableInlineImageStyle } from '../../../src/features/formula-export/document-export-files.ts';

test('portable inline SVG keeps its em width and aligns its measured baseline, not its bottom', () => {
  assert.equal(portableInlineImageStyle({width:33,height:22,baselineEm:1}), 'width:3em;vertical-align:-1em');
  assert.equal(portableInlineImageStyle({width:22,height:11,baselineEm:1}), 'width:2em;vertical-align:0em');
  assert.equal(portableInlineImageStyle({width:11,height:22}), 'width:1em');
});

function newCapture({title='<unsafe>', formulas=[{id:'f-1',source:'<img src=x onerror=alert(1)>&',display:'inline'}], parts=['<p>',{formulaId:'f-1'},'</p>'],assets=[]}={}) {
  return {snapshot:captureExportSnapshot({docId:'fixture',title,formulas}),parts,assets,issues:[]};
}
function noFreshResult(capture) {
  const {snapshot} = capture;
  return {snapshot, rows:snapshot.formulas.map(formula=>({formula,imageKey:null})),images:[],
    failures:[{id:'f-1',code:'compile'}],stats:{total:snapshot.formulas.length,failed:1,rendered:0,reused:0}};
}

const signal = new AbortController().signal;
const make = (capture, result = noFreshResult(capture), options = {}) => packageDocumentExport(capture,result,{signal,format:'portable',...options});

test('HTML preserves encoded failed formula source and produces an explicit accounting section', async () => {
  const capture = newCapture();
  const output = await make(capture);
  const html = await output.blob.text();
  assert.match(html,/Content-Security-Policy.*default-src 'none'; img-src data:/);
  assert.match(html,/Formula unavailable: <code>&lt;img src=x onerror=alert\(1\)&gt;&amp;<\/code>/);
  assert.match(html,/<title>&lt;unsafe&gt;<\/title>/);
  assert.match(html,/<li>f-1: compile<\/li>/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.equal(output.filename,'unsafe-math.html');
  assert.deepEqual(output.report.failures,[{id:'f-1',code:'compile'}]);
  assert.ok(Object.isFrozen(output.report.failures));
});

async function readStoredIndexHtml(blob) {
  // index.html is the first local STORE member in the compact export.
  const zip = Buffer.from(await blob.arrayBuffer());
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.readUInt16LE(8), 0);
  const nameEnd = 30 + zip.readUInt16LE(26);
  assert.equal(zip.toString('utf8', 30, nameEnd), 'index.html');
  const start = nameEnd + zip.readUInt16LE(28);
  return new TextDecoder('utf-8', {fatal:true}).decode(zip.subarray(start, start + zip.readUInt32LE(18)));
}

const bmpPrefix = '文'.repeat(80);
const supplementaryCjk = '\u{20000}';
const filenameCases = [
  ['supplementary CJK exactly fits', bmpPrefix.slice(0, 78) + supplementaryCjk + '後', bmpPrefix.slice(0, 78) + supplementaryCjk],
  ['supplementary CJK would split', bmpPrefix.slice(0, 79) + supplementaryCjk + '後', bmpPrefix.slice(0, 79)],
  ['supplementary CJK starts after the cap', bmpPrefix + supplementaryCjk + '後', bmpPrefix],
  ['ASCII retains the 80-unit cap', 'A'.repeat(80) + 'B', 'A'.repeat(80)],
  ['BMP slug uses NFC and keeps allowed punctuation', '.-Cafe\u0301  中文_2.v1-.', 'Café-中文_2.v1'],
  ['empty slug uses the existing fallback', '.. --.', 'document'],
];
test('portable and compact exports preserve titles and use the same Unicode-safe filename', async () => {
  for (const [label, title, base] of filenameCases) {
    const capture = newCapture({title});
    const result = noFreshResult(capture);
    for (const [format, extension] of [['portable', 'html'], ['compact', 'zip']]) {
      const output = await make(capture, result, {format});
      const html = format === 'compact' ? await readStoredIndexHtml(output.blob) : await output.blob.text();
      assert.equal(/<title>(.*?)<\/title>/.exec(html)?.[1], title, label);
      assert.ok(output.filename.isWellFormed(), label);
      assert.equal(output.filename, base + '-math.' + extension, label);
    }
  }
});

test('refuses dropped, doubled or changed formula slots, including frozen scope context', async () => {
  const capture = newCapture();
  const other = newCapture({formulas:[{...capture.snapshot.formulas[0],blockId:'20261129123456-abcde12'}]});
  await assert.rejects(make(capture,noFreshResult(other)),{code:'context'});
  await assert.rejects(make({...capture,parts:['<p>no math</p>']}),{code:'context'});
  await assert.rejects(make({...capture,parts:[{formulaId:'f-1'},{formulaId:'f-1'}]}),{code:'context'});
  await assert.rejects(make({...capture,parts:[{formulaId:'f-9'}]}),{code:'context'});
});

test('forbidden paths are never read; a fake HTML body is not repackaged and safe references use one copy', async () => {
  const sources=['https://example.invalid/read.png','assets/owned.png','assets/owned.png','assets/no.png'];
  const assets=sources.map((path,i)=>({id:`a-${i}`,path,alt:'safe < image'}));
  const capture=newCapture({assets,parts:[{formulaId:'f-1'},...assets.map(({id:assetId})=>({assetId}))]});
  const calls=[];
  const actualPng=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwrzj4HwAEygJw010K9QAAAABJRU5ErkJggg==','base64'));
  const output=await make(capture,noFreshResult(capture),{loadAsset:async(path)=>{
    calls.push(path);return {mime:'image/png',bytes:path.endsWith('owned.png')?actualPng:new TextEncoder().encode('<html>not an image</html>')};
  }});
  const html=await output.blob.text();
  assert.deepEqual(calls,['assets/owned.png','assets/no.png']);
  assert.equal((html.match(/src="data:image\/png;base64,/g)||[]).length,2);
  const emitted = /src="(data:image\/png;base64,[^"]+)"/.exec(html)[1];
  assert.equal(isSerializedPortableImageSource(output,emitted),true);
  assert.equal(isSerializedPortableImageSource(output,emitted + 'AAAA'),false);
  assert.equal(isSerializedPortableImageSource({...output},emitted),false);
  assert.equal((html.match(/Image unavailable/g)||[]).length,2);
  assert.deepEqual(output.report.failures,[{id:'f-1',code:'compile'},{id:'a-0',code:'attachment-unavailable'},{id:'a-3',code:'attachment-unavailable'}]);
});

test('attachment budget covers unsuccessful attempts and signature-only raster is refused', async () => {
  const assets = Array.from({length:24},(_,i)=>({id:`a-${i}`,path:`assets/img-${i}.png`,alt:'native attachment'}));
  const capture=newCapture({assets,parts:[{formulaId:'f-1'},...assets.map(({id:assetId})=>({assetId}))]});
  const ceilings=[];
  const output=await make(capture,noFreshResult(capture),{async loadAsset(path,_signal,ceiling){
    ceilings.push(ceiling);
    if (path==='assets/img-0.png') return {mime:'image/png',bytes:Uint8Array.from([137,80,78,71,13,10,26,10])};
    return null;
  }});
  assert.deepEqual(ceilings,[8388608,8388608,8388608,8388600]);
  assert.equal(output.report.failures.filter(e=>e.code==='attachment-unavailable').length,24);
  assert.doesNotMatch(await output.blob.text(),/data:image\/png;base64/);
});

test('a queued cancel at post-archive checkpoint prevents publication', async () => {
  const control=new AbortController();
  let checkpoints=0;
  const capture=newCapture();
  await assert.rejects(make(capture,noFreshResult(capture),{signal:control.signal,format:'compact',yieldToHost:()=>new Promise(resolve=>setTimeout(()=>{
    if(++checkpoints===3)control.abort();
    resolve();
  },0))}),{name:'AbortError'});
  assert.equal(checkpoints,3);
});

test('pre-aborted assembly refuses to read or produce an artifact', async () => {
  const control = new AbortController();control.abort();
  const capture=newCapture();
  await assert.rejects(make(capture,noFreshResult(capture),{signal:control.signal,loadAsset(){assert.fail('must never load');}}),{name:'AbortError'});
});
