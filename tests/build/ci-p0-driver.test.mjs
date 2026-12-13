import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { p0StepTimeoutMs, runP0Step } from '../../scripts/test/ci-p0.mjs';

const repositoryRoot=fileURLToPath(new URL('../../',import.meta.url));
function fixture(t) {
  const out=mkdtempSync(join(tmpdir(),'ci-p0-step-'));
  t.after(()=>rmSync(out,{recursive:true,force:true}));
  const report={steps:[]};
  return {cwd:repositoryRoot,env:process.env,out,report};
}

test('only the cold production build receives a longer bounded budget',()=>{
  assert.equal(p0StepTimeoutMs('offline-build-and-abi'),480_000);
  for(const label of ['strict-types','all-tests','real-compiler-smoke','real-compiler-presets','real-worker-capability-matrix']) {
    assert.equal(p0StepTimeoutMs(label),180_000,label);
  }
  const source=readFileSync(new URL('../../scripts/test/ci-p0.mjs',import.meta.url),'utf8');
  assert.match(source,/--test-timeout=30000/,'per-test timeouts must remain enforced');
});

test('a successful step receives its environment and records its full log and budget',t=>{
  const context=fixture(t);
  const stdout=runP0Step({...context,label:'success',args:['-e','console.log(process.env.P0_DRIVER_TEST);console.error("stderr marker")'],
    env:{...process.env,P0_DRIVER_TEST:'stdout marker'},timeoutMs:2000});
  assert.equal(stdout,'stdout marker\n');
  const [step]=context.report.steps;
  assert.equal(step.status,0);
  assert.equal(step.errorCode,null);
  assert.equal(step.timeoutMs,2000);
  assert.match(readFileSync(step.log,'utf8'),/stdout marker\nstderr marker/);
  assert.equal(step.tail,undefined,'successful steps do not duplicate the log in the report');
});

test('a nonzero child exit fails and exposes a bounded tail while retaining the complete log',t=>{
  const context=fixture(t),messages=[];
  t.mock.method(console,'error',message=>messages.push(message));
  assert.throws(()=>runP0Step({...context,label:'failure',args:['-e','process.stdout.write("x".repeat(10000));console.error("failure marker");process.exit(7)'],timeoutMs:2000}),/failure failed/);
  const [step]=context.report.steps;
  assert.equal(step.status,7);
  assert.equal(step.timeoutMs,2000);
  assert.equal(step.tail.length,8000);
  assert.match(step.tail,/failure marker/);
  assert.ok(readFileSync(step.log,'utf8').length>10000);
  assert.match(messages.join('\n'),/failure failed.*budget 2000ms, code 7/);
  assert.match(messages.join('\n'),/failure marker/);
});

test('a timed out child stays a failure with an explicit error code, signal and diagnostics',t=>{
  const context=fixture(t),messages=[];
  t.mock.method(console,'error',message=>messages.push(message));
  assert.throws(()=>runP0Step({...context,label:'timeout',args:['-e','console.error("waiting marker");setInterval(()=>{},1000)'],timeoutMs:500}),{code:'ETIMEDOUT'});
  const [step]=context.report.steps;
  assert.equal(step.status,null);
  assert.equal(step.signal,'SIGTERM');
  assert.equal(step.errorCode,'ETIMEDOUT');
  assert.equal(step.timeoutMs,500);
  // A contended runner can time out before the child reaches its first write.
  assert.equal(readFileSync(step.log,'utf8'),step.tail);
  assert.match(messages.join('\n'),/budget 500ms, code ETIMEDOUT/);
});

test('the driver import is inert while its CLI still enforces the original usage',()=>{
  assert.throws(()=>execFileSync(process.execPath,['scripts/test/ci-p0.mjs'],{cwd:repositoryRoot,encoding:'utf8',stdio:'pipe'}),error=>{
    assert.equal(error.status,1);
    assert.match(error.stderr,/usage: node scripts\/test\/ci-p0.mjs tmp\/e108-ci-NEW/);
    return true;
  });
});
