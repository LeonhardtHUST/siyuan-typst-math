// Isolated patched Web only. Delays delivery of one actual trusted Worker event.
(() => {
  if (location.hostname !== '127.0.0.1' || globalThis.__e106LateReply) return;
  const workerPath = '/plugins/siyuan-typst-plugin-next/typst-worker.mjs';
  const NativeWorker = Worker, addEvent = EventTarget.prototype.addEventListener, removeEvent = EventTarget.prototype.removeEventListener;
  const events = [];
  let actors = 0, armedFor = null, held = null;
  const record = (kind, data = {}) => {
    if (events.length >= 100) throw new Error('E1-06 late probe overflow');
    events.push({ seq:events.length + 1, kind, ...data });
  };
  const job = (m, id = m.jobId) => [m.workerInstanceId, m.generation, id].join('/');
  function wrappedWorker(url, options) {
    const resolved = new URL(url, location.href);
    const port = new NativeWorker(url, options);
    if (resolved.origin !== location.origin || resolved.pathname !== workerPath) return port;
    const actor = ++actors;
    const nativeSend = port.postMessage, nativeTerminate = port.terminate;
    const registrations = new Map(), sources = new Map();
    record('construct', { actor, type:options?.type });
    port.postMessage = function (...args) {
      const message = args[0];
      const result = Reflect.apply(nativeSend, this, args);
      if (armedFor && message?.kind === 'compile' && message.protocolVersion === 1) {
        const source = message.job.context.source;
        if (source.includes(armedFor)) {
          const tuple = job(message, message.job.jobId);
          sources.set(tuple, source);
          record('compile', { actor, tuple, source });
        }
      }
      return result;
    };
    port.addEventListener = function (type, listener, opts) {
      if (type !== 'message' || typeof listener !== 'function') return Reflect.apply(addEvent, this, [type, listener, opts]);
      const wrapper = function (event) {
        const m = event.data;
        if (event.isTrusted && m?.protocolVersion === 1 && m.kind === 'result') {
          const tuple = job(m);
          const source = sources.get(tuple);
          if (source !== undefined) {
            const page = m.outcome?.artifact?.pages?.[0];
            const recordShape = { actor, tuple, source, outcome:m.outcome?.type, viewBox:page?.viewBox ?? null,
              trusted:true, wasmCompilerReportedSvg:typeof page?.svg === 'string' && page.svg.length > 0 };
            sources.delete(tuple);
            if (held) throw new Error('Expected just one held Worker event');
            held = { listener, port, event, recordShape };
            record('held', recordShape);
            return;
          }
        }
        return listener.call(this, event);
      };
      registrations.set(listener, wrapper);
      return Reflect.apply(addEvent, this, [type, wrapper, opts]);
    };
    port.removeEventListener = function (type, listener, opts) {
      const wrapper = type === 'message' ? registrations.get(listener) : undefined;
      if (wrapper) { registrations.delete(listener); record('removed-reply-listener', { actor }); }
      return Reflect.apply(removeEvent, this, [type, wrapper ?? listener, opts]);
    };
    port.terminate = function (...args) {
      const result = Reflect.apply(nativeTerminate,this,args);
      record('terminate', { actor, replyListeners:registrations.size });
      return result;
    };
    return port;
  }
  Object.setPrototypeOf(wrappedWorker, NativeWorker);
  wrappedWorker.prototype = NativeWorker.prototype;
  globalThis.Worker = wrappedWorker;
  globalThis.__e106LateReply = {
    arm(str) {
      if (armedFor || !/^c\+d\+932016$/.test(str)) throw new Error('Invalid isolated test arm');
      armedFor = str;
      return true;
    },
    snapshot:()=>({held:held?.recordShape ?? null, events:events.slice()}),
    replay() {
      if (!held || !held.event.isTrusted) throw new Error('No original trusted event to replay');
      held.listener.call(held.port, held.event);
      record('replay-old-listener', {actor:held.recordShape.actor,tuple:held.recordShape.tuple,trusted:held.event.isTrusted});
      return true;
    },
  };
})();
