// P0 build and runtime validation. Hydrate the existing frozen lock + assets
// beforehand, then execute here with only loopback available. No publication.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateRelease } from '../check-release.mjs';

// Cold production builds compress every locked font and WASM asset with Brotli
// quality 11. A successful hosted build already took 132s; the old uniform 180s
// budget left little headroom for runner contention. Keep every step bounded,
// while retaining the separate 30s limit on each unit test.
export const p0StepTimeoutMs = label => label === 'offline-build-and-abi' ? 480_000 : 180_000;

export function runP0Step({label,args,cwd,env,out,report,timeoutMs=p0StepTimeoutMs(label)}) {
  assert.ok(Number.isSafeInteger(timeoutMs) && timeoutMs > 0, 'step timeout must be a positive integer');
  const start=performance.now();
  console.log(`[p0] ${label} (timeout ${timeoutMs}ms)`);
  const result=spawnSync(process.execPath,args,{cwd,env,encoding:'utf8',maxBuffer:32*1024*1024,timeout:timeoutMs});
  const stdout=result.stdout??'',stderr=result.stderr??'';
  const log=join(out,`${label}.log`);writeFileSync(log,stdout+stderr,{flag:'wx'});
  const step={label,args,status:result.status,signal:result.signal,elapsedMs:performance.now()-start,
    timeoutMs,errorCode:result.error?.code??null,log};
  report.steps.push(step);
  if(result.error || result.status!==0) {
    step.tail=(stdout+stderr).slice(-8000);
    console.error(`[p0] ${label} failed after ${Math.round(step.elapsedMs)}ms (budget ${timeoutMs}ms, code ${step.errorCode??result.status}, signal ${result.signal??'none'}): ${log}\n${step.tail}`);
    if(result.error)throw result.error;
    assert.equal(result.status,0,`${label} failed: ${log}`);
  }
  return stdout;
}

async function main() {
const repo=realpathSync(new URL('../..',import.meta.url));
const arg=process.argv[2];
assert.equal(process.argv.length,3,'usage: node scripts/test/ci-p0.mjs tmp/e108-ci-NEW');
const tmp=join(repo,'tmp');mkdirSync(tmp,{recursive:true});assert.equal(realpathSync(tmp),tmp,'tmp must not redirect elsewhere');
const out=resolve(arg);
assert.ok(dirname(out)===tmp && /^e108-ci-[a-z0-9-]+$/.test(basename(out)) && !existsSync(out));
const network=Object.values(networkInterfaces()).flat();
assert.ok(network.some(a=>a.address==='127.0.0.1')&&network.every(a=>a.internal),'run in a private namespace with only loopback up');
assert.ok(Number(process.versions.node.split('.')[0])>=24);
mkdirSync(out,{mode:0o700});
const dist=join(out,'dist'), archivePath=join(out,'package.zip');
const config={...process.env,TYPST_OUTPUT_DIR:dist,TYPST_REQUIRE_SDK_LICENSE_FILES:'1'};
const report={pass:false,node:process.version,isolation:'private loopback-only network namespace',steps:[]};
const run=(label,args,customEnv=config)=>runP0Step({label,args,cwd:repo,env:customEnv,out,report});
const sha=async f=>{const hash=createHash('sha256');for await(const b of createReadStream(f))hash.update(b);return hash.digest('hex');};
try {
  run('strict-types',['--run','typecheck:strict']);
  run('offline-build-and-abi',['--run','build:offline']);
  const tap=run('all-tests',['--test','--test-reporter=tap','--test-timeout=30000','tests/**/*.test.mjs','scripts/test/fonts-ttf-real.test.mjs']);
  for(const re of [/^# fail 0$/m,/^# todo 0$/m])assert.match(tap,re);
  const passed=Number(/^# pass (\d+)$/m.exec(tap)?.[1]);
  const skipped=Number(/^# skipped (\d+)$/m.exec(tap)?.[1]);
  assert.ok(passed>0&&Number(/^# tests (\d+)$/m.exec(tap)?.[1])===passed+skipped);
  // Some tests are environment-conditional by design (browser-only DOM checks, an
  // optional TeX backend). They may skip, but every skip has to say why, and the
  // count is bounded so a broad condition cannot silently hide the suite.
  const skipLines=[...tap.matchAll(/^ok \d+ - .+ # SKIP (.+)$/gm)].map(m=>m[1].trim());
  assert.equal(skipLines.length,skipped,'every skipped test must carry an explicit reason');
  assert.ok(skipLines.every(reason=>reason.length>0),'a skip without a reason is a silent hole');
  assert.ok(skipped<=20,`unexpected number of skips: ${skipped}`);
  for(const reason of skipLines){assert.ok(/浏览器|document|TYPST_TEX_TEMML|temml/.test(reason),`undeclared skip reason: ${reason}`);}
  report.tests={passed,failed:0,skipped};
  const smokeDir=join(out,'compiler-smoke');
  run('real-compiler-smoke',['scripts/test/compiler-smoke.mjs','--out-dir',smokeDir]);
  run('real-compiler-presets',['scripts/test/presets-compile.mjs']);
  run('real-worker-capability-matrix',['scripts/test/engine-capability-gate.mjs',dist]);
  const release=await validateRelease({root:dist,sourceRoot:repo,archivePath});
  writeFileSync(join(out,'local-package-validation.json'),JSON.stringify(release,null,2)+'\n',{flag:'wx'});
  assert.ok(release.ok===true || release.pass===true,'local package validation rejected the isolated archive');
  report.artifact={archive:await sha(archivePath),entry:await sha(join(dist,'index.js')),worker:await sha(join(dist,'typst-worker.mjs'))};
  report.inputs={assetLock:await sha(join(repo,'scripts/assets-lock.json')),bunLock:await sha(join(repo,'bun.lock'))};
  report.pass=true;
}catch(error){report.error=String(error?.stack??error);throw error;}
finally{writeFileSync(join(out,'ci-p0.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});}

}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) await main();
