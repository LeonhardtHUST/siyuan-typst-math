// Download fixtures separately; this gate accepts only exact locked files and runs offline.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {verifyInstallDependencies} from '../../src/features/packages/dependencies.ts';
import {installLocalPackage} from '../../src/features/packages/install.ts';
import {validate_installed_package} from '../../src/features/packages/validate.ts';
import {getRuntimeEngineIdentity,runtimeAssets,runtimeAssetVirtualPath,runtimePluginName} from '../../src/typst/runtime-assets.ts';
import {createTypstWorkerRuntime} from '../../src/typst/worker-runtime.ts';
import {protocolLimits,validateWorkerMessage} from '../../src/typst/worker-protocol.ts';

const root=realpathSync(fileURLToPath(new URL('../../',import.meta.url))),tmp=join(root,'tmp');
assert.equal(process.argv.length,5,'usage: node scripts/test/universe-examples-gate.mjs <built dist> <locked archive dir> tmp/e307-*');
const [dist,archives]=process.argv.slice(2,4).map(x=>realpathSync(x)),out=resolve(process.argv[4]);
assert.equal(dirname(out),tmp);assert.match(out.slice(tmp.length+1),/^e307-[a-z0-9-]+$/);
assert.ok(Object.values(networkInterfaces()).flat().every(x=>x.internal),'offline network namespace required');
mkdirSync(out,{mode:0o700});
const examples=join(root,'examples','universe'),lock=JSON.parse(readFileSync(join(examples,'packages.lock.json'),'utf8'));
assert.equal(lock.schemaVersion,1);assert.equal(lock.registry,'https://packages.typst.org/preview/');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex'), ab=bytes=>Uint8Array.from(bytes).buffer;
const report={pass:false,archives:[],cases:[],networkAttempts:[]};
const origin='http://127.0.0.1:34189',assetBaseUrl=`${origin}/plugins/${runtimePluginName}/`;
const budgets={maxSourceBytes:protocolLimits.maxSourceBytes,maxOutputBytes:protocolLimits.maxPdfOutputBytes,maxResources:protocolLimits.maxResources,
  maxResourceBytes:protocolLimits.maxResourceBytes,maxTotalResourceBytes:protocolLimits.maxTotalResourceBytes};
const engine=await getRuntimeEngineIdentity(),zero=digest('');
report.engine=engine;
const assets=runtimeAssets.map(pin=>{const bytes=readFileSync(join(dist,pin.path));assert.equal(bytes.length,pin.size);assert.equal(digest(bytes),pin.sha256);
  return {virtualPath:runtimeAssetVirtualPath(pin),role:pin.path.startsWith('fonts/')?'font':'asset',sizeBytes:pin.size,sha256:pin.sha256,payload:{type:'bytes',bytes:ab(bytes)}};});
const originalFetch=globalThis.fetch;
globalThis.fetch=async input=>{report.networkAttempts.push(String(input));throw Error('offline gate rejects fetch');};
const loaded=[],workers=[];
async function world(extraPackages){
  const header={protocolVersion:1,workerInstanceId:`e307-${workers.length+1}`,generation:1}, posted=[];
  const worker=createTypstWorkerRuntime({trustedOrigin:origin,assetBaseUrl,postMessage:(message,transfer)=>posted.push(structuredClone(message,{transfer:transfer??[]}))});
  workers.push(worker);
  await worker.receive({...header,kind:'initialize',engine,assetBaseUrl,budgets,assets,extraPackages});
  assert.equal(worker.state,'ready',JSON.stringify(posted));
  return {worker,async run(source,{csv}={}){
    const id=posted.filter(row=>row.kind==='result').length+1;
    const resources=csv===undefined?[]:[{virtualPath:'/project/measurements.csv',role:'asset',sizeBytes:csv.length,sha256:digest(csv),payload:{type:'bytes',bytes:ab(csv)}}];
    await worker.receive({...header,kind:'compile',job:{jobId:id,context:{source,display:'block',mode:'document',inputs:{},format:'svg',baselinePolicy:'none',
      templateVersion:'prepared-v1',preambleDigest:zero,presetDigest:zero,dependencyDigest:csv===undefined?zero:digest(csv),fontDigest:engine.fontDigest,
      hostPostProcessVersion:'universe-gate-v1',textSize:13,displayScale:1,colorMode:'original',maxWidth:null,resources}}});
    const until=performance.now()+18000;
    while(performance.now()<until){
      const r=posted.find(row=>row.kind==='result'&&row.jobId===id);
      if(r){const valid=validateWorkerMessage(r,{trustedOrigin:origin,trustedPluginName:runtimePluginName,assetBaseUrl,budgets});assert.equal(valid.ok,true,JSON.stringify(valid));return valid.message.outcome;}
      await nextTurn();
    }
    assert.fail(`Worker job ${id} did not finish: ${JSON.stringify(posted.slice(-3))}`);
  }};
}
const source=file=>readFileSync(join(examples,`${file}.typ`),'utf8');
function verifySvg(id,outcome){
  assert.equal(outcome.type,'success',JSON.stringify(outcome));assert.equal(outcome.artifact.format,'svg');assert.equal(outcome.artifact.pages.length,1);
  const {svg,viewBox}=outcome.artifact.pages[0];
  assert.ok(viewBox.width>0&&viewBox.height>0);assert.match(svg,/<(?:path|line|polyline|circle)\b/);assert.doesNotMatch(svg,/<image\b/,'diagram should export vector geometry');
  const paths=[...svg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(x=>x[1]);assert.ok(paths.length>0);
  const file=join(out,`${id}.svg`);writeFileSync(file,svg,{flag:'wx'});
  const proof={id,file,sha256:digest(svg),paths:paths.length,geometrySha256:digest(JSON.stringify(paths)),viewBox,diagnostics:outcome.diagnostics};
  report.cases.push(proof);return proof;
}
try{
  for(const row of lock.packages){
    assert.match(row.name,/^[a-z][a-z0-9-]+$/);assert.match(row.version,/^\d+\.\d+\.\d+$/);
    const filename=`${row.name}-${row.version}.tar.gz`,data=readFileSync(join(archives,filename));assert.equal(data.length,row.bytes);
    const verified=await installLocalPackage({namespace:'preview',name:row.name,version:row.version,expectedSha256:row.sha256,maxBytes:1024*1024},new File([data],filename),async bytes=>digest(bytes));
    assert.equal(verified.ok,true,`${filename}: ${JSON.stringify(verified)}`);
    const pkg=verified.package;assert.equal(validate_installed_package(pkg.spec,pkg.files),null);
    const locked={spec:pkg.spec,archiveSha256:row.sha256,dependencies:pkg.dependencies};
    assert.equal(verifyInstallDependencies(locked,loaded.map(x=>x.locked)),null,filename);
    loaded.push({locked,wire:{...pkg.spec,files:pkg.files.map(({path,base64})=>({path,bytes:ab(Buffer.from(base64,'base64'))}))}});
    report.archives.push({filename,sha256:row.sha256,bytes:row.bytes,dependencies:pkg.dependencies,entrypoint:pkg.entrypoint});
  }
  const compiler=await world(loaded.map(x=>x.wire));
  verifySvg('geometry',await compiler.run(source('geometry')));
  verifySvg('flow',await compiler.run(source('flow')));
  const csv=readFileSync(join(examples,'measurements.csv'));
  const delta=Buffer.from(csv.toString('utf8').replace('1,3','1,2').replace('2,2','2,3'));
  assert.equal(delta.length,csv.length);assert.notEqual(digest(delta),digest(csv));
  report.csv={before:digest(csv),after:digest(delta),bytes:csv.length};
  const before=verifySvg('curve',await compiler.run(source('curve'),{csv}));
  const after=verifySvg('curve-updated',await compiler.run(source('curve'),{csv:delta}));
  assert.notEqual(before.geometrySha256,after.geometrySha256,'CSV change must alter vector paths, not merely SVG metadata');
  const restored=verifySvg('curve-restored',await compiler.run(source('curve'),{csv}));
  assert.equal(before.geometrySha256,restored.geometrySha256);
  const negative=await world([]);
  const failed=await negative.run(source('flow'));
  assert.equal(failed.type,'compile-error');assert.match(failed.diagnostics[0].message,/package not found.*fletcher:0\.5\.8/);
  report.cases.push({id:'missing-fletcher',diagnostic:failed.diagnostics[0].message});
  verifySvg('ordinary-after-package-failure',await negative.run('#set page(width: auto, height: auto, margin: 0pt)\n$x + 1$'));
  assert.deepEqual(report.networkAttempts,[]);report.pass=true;
}catch(error){report.error=String(error?.stack??error);throw error;}
finally{
  for(const worker of workers)worker.dispose();globalThis.fetch=originalFetch;
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({pass:report.pass,archives:report.archives.length,cases:report.cases.map(x=>x.id),error:report.error}));
}
