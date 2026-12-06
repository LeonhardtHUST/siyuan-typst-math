import { runtimePluginName } from "./runtime-assets.ts";
import { createTypstWorkerRuntime } from "./worker-runtime.ts";
import type { WorkerMessage } from "./worker-protocol.ts";

type WorkerMessageEvent = { readonly data: unknown };

type WorkerGlobalScope = {
  readonly location: { readonly origin: string; readonly href: string };
  addEventListener(type: "message", listener: (event: WorkerMessageEvent) => void): void;
  postMessage(message: WorkerMessage, transfer?: ArrayBuffer[]): void;
};

function deploymentAssetBase(scope: WorkerGlobalScope): string {
  const location = scope.location;
  const scriptUrl = new URL(location.href);
  const directory = new URL(".", scriptUrl);
  if (directory.origin !== location.origin) {
    throw new Error("typst worker script must stay on the worker origin");
  }
  return directory.href;
}

const scope = globalThis as unknown as WorkerGlobalScope;
const runtime = createTypstWorkerRuntime({
  trustedOrigin: scope.location.origin,
  assetBaseUrl: deploymentAssetBase(scope),
  pluginName: runtimePluginName,
  postMessage: (message, transfer) => scope.postMessage(message, transfer),
  onFatalTransportError: (failure) => {
    setTimeout(() => {
      throw new Error(`typst worker outbound transport failed: ${failure.code}`);
    }, 0);
  },
});

scope.addEventListener("message", (event) => {
  void runtime.receive(event.data);
});
