from pathlib import Path

out = Path(__file__).resolve().parent
src = out.parent

def once(text, old, new):
    assert text.count(old) == 1, old
    return text.replace(old, new)

r = (src / 'run.sh').read_text()
r = r.replace('E5-02', 'E5-03').replace('r223', 'r248').replace('formula index staging', 'idle-worker staging')
r = once(r, 'runuser timeout unzip', 'runuser unzip')
r = once(r, 'timeout --kill-after=10s 300s runuser', 'runuser')
r = once(r, '  /usr/bin/xvfb-run', '''  --setenv EXPECT_UID "$(id -u ubuntu)" \\
  --setenv HOST_MNT "$(readlink /proc/self/ns/mnt)" --setenv HOST_NET "$(readlink /proc/self/ns/net)" \\
  --setenv HOST_PID "$(readlink /proc/self/ns/pid)" \\
  /usr/bin/xvfb-run''')
(out / 'run.sh').write_text(r)

g = (src / 'gate.mjs').read_text()
g = g.replace('E3-04 task-80 only', 'E5-03 recovery only').replace('missing authorized r205 pin', 'missing authorized r248 pin')
g = once(g, "const measure=readFileSync('/gate/observe-formulas.js','utf8');\n", '')
g = once(g, "  assert.notEqual(process.getuid(),0);", '''  assert.notEqual(process.getuid(),0);
  assert.equal(String(process.getuid()),process.env.EXPECT_UID);
  const namespaces=Object.fromEntries(['mnt','net','pid'].map(k=>[k,readlinkSync(`/proc/self/ns/${k}`)]));
  const hostNamespaces=Object.fromEntries(['mnt','net','pid'].map(k=>[k,process.env[`HOST_${k.toUpperCase()}`]]));
  for(const k of Object.keys(namespaces)){assert.match(hostNamespaces[k],/^\\w+:\\[\\d+\\]$/);assert.notEqual(namespaces[k],hostNamespaces[k]);}
  const mounts=Object.fromEntries(readFileSync('/proc/self/mountinfo','utf8').trim().split('\\n').map(l=>l.split(' ')).map(f=>[f[4],f[5].split(',')]));
  const inputs=['/opt/siyuan','/opt/node','/gate'];
  for(const path of inputs)assert.ok(mounts[path]?.includes('ro'),`input is not read-only: ${path}`);
  assert.ok(mounts['/fixture']?.includes('rw'));
  report.isolation={uid:process.getuid(),interfaces,namespaces,hostNamespaces,node:process.version,readOnlyInputs:inputs};''')
g = once(g, "  report.isolation={uid:process.getuid(), interfaces, namespaces:Object.fromEntries(['mnt','net','pid'].map(k=>[k,readlinkSync(`/proc/self/ns/${k}`)])), node:process.version};\n", '')
g = once(g, "  await click('raster');await ready('png');\n", "  await click('raster');const firstReady=await ready('png');const readyAt=performance.now();\n")
g = once(g, '  const base=await workerIds();entry.baseWorkers=base.length;', '  const base=await workerIds();entry.baseWorkers=base.length;entry.workerTargets={baseline:base};')
g = once(g, '  const first=await newWorker([]);', '  const first=await newWorker([]);entry.workerTargets.initial=first;entry.firstRasterReady=firstReady;')
g = once(g, '  const start=Date.now();await baseline();entry.idleObservedMs=Date.now()-start;', '  await baseline();entry.idleObservedMs=Math.round(performance.now()-readyAt);entry.workerTargets.afterIdle=await workerIds();assert.deepEqual(entry.workerTargets.afterIdle,base);')
g = once(g, "  await click('png');const begin", "  entry.afterIdle=current;\n  await click('png');const begin")
g = once(g, '  const png=readFileSync(`${downloads}/${begin.guid}`);assert.equal(png.readUInt32BE(16),256);assert.equal(png.readUInt32BE(20),144);entry.png={guid:begin.guid,sha256:hash(png),size:[256,144]};', '''  assert.match(begin.guid,/^[a-f\\d-]{36}$/i);
  const png=readFileSync(`${downloads}/${begin.guid}`);assert.ok(png.length>33);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.toString('ascii',12,16),'IHDR');assert.equal(png.readUInt32BE(16),256);assert.equal(png.readUInt32BE(20),144);
  entry.png={guid:begin.guid,sha256:hash(png),bytes:png.length,size:[256,144],download:{begin,end}};
  assert.deepEqual(await workerIds(),base,'cached download should not rebuild the compiler');
  writeFileSync('/fixture/recovered.png',png,{flag:'wx',mode:0o644});''')
g = once(g, 'const second=await newWorker([first]);', 'const second=await newWorker([first]);entry.workerTargets.afterRasterRebuild=second;')
g = once(g, 'const third=await newWorker([first,second]);', 'const third=await newWorker([first,second]);entry.workerTargets.afterPdfRebuild=third;')
g = once(g, '    assert.notEqual(entry.kernelPid,report.seed.process.pid);', '''    assert.notEqual(entry.kernelPid,report.seed.process.pid);
    entry.processUids=Object.fromEntries([handle.proc.pid,entry.kernelPid].map(pid=>[pid,readFileSync(`/proc/${pid}/status`,'utf8').match(/^Uid:\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)$/m)?.slice(1)]));
    for(const uids of Object.values(entry.processUids))assert.deepEqual(uids,Array(4).fill(process.env.EXPECT_UID));''')
x=g.index('    net.phase(\'safeQuit\');')
y=g.index('    entry.documentHashes=',x)
quitbody=g[x:y].replace('    page.close();page=undefined;\n','')
g=g[:x]+"    await safeQuit(page,net,entry,handle);\n"+g[y:]
g=once(g,'async function boot(number){','async function safeQuit(page,net,entry,handle){\n'+quitbody+'}\n\nasync function boot(number){')
g=once(g, '  }finally{net?.summarize();page?.close();browser?.close();}', '''  }catch(e){
    if(page&&net&&!entry.quit&&!handle.status.exit)try{await safeQuit(page,net,entry,handle);}catch(q){report.errors.push(`Safe Quit on failure: ${q.message}`);}
    throw e;
  }finally{net?.summarize();page?.close();browser?.close();}''')
x=g.index('  for(const h of owned)if(!h.status.exit)'); y=g.index('   try{await until(()=>appProcesses()',x) if '   try{await until(()=>appProcesses()' in g[x:] else g.index('  try{await until(()=>appProcesses()',x)
g=g[:x]+'''  for(const h of owned)if(h.proc.pid&&!h.status.exit){
    h.status.cleanup='SIGTERM to owned child only';
    h.proc.kill('SIGTERM');
    if(!await finish(h,10000)){
      report.passed=false;report.errors.push(`owned child ${h.proc.pid} did not stop on SIGTERM`);process.exitCode=1;
    }
  }
'''+g[y:]
g=once(g,"  else console.log('E5-03 stock Linux isolated document Worker lifecycle PASS');", "  else console.log('E5-03 stock Linux isolated document Worker lifecycle PASS');")
assert 'SIGKILL' not in g and 'kill-after' not in r
(out / 'gate.mjs').write_text(g)
