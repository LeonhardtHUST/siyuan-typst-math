/**
 * Minimal ambient types for the `brotli-dec-wasm/web` subpath export.
 *
 * The package exposes it through `exports` (Node "exports" resolution), while
 * this repository type-checks with classic `moduleResolution: "Node"`, which
 * cannot read that map. Runtime resolution (Vite and Node ESM) uses the real
 * package export; only TypeScript needs this shim.
 */
declare module "brotli-dec-wasm/web" {
  export enum BrotliStreamResultCode {
    ResultSuccess = 1,
    NeedsMoreInput = 2,
    NeedsMoreOutput = 3,
  }

  export class BrotliStreamResult {
    private constructor();
    free(): void;
    buf: Uint8Array;
    code: BrotliStreamResultCode;
    input_offset: number;
  }

  export class DecompressStream {
    constructor();
    free(): void;
    decompress(input: Uint8Array, output_size: number): BrotliStreamResult;
    total_out(): number;
  }

  export function decompress(buf: Uint8Array): Uint8Array;

  export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;
  export type SyncInitInput = BufferSource | WebAssembly.Module;

  export function initSync(module: { module: SyncInitInput } | SyncInitInput): unknown;

  export default function __wbg_init(
    module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>,
  ): Promise<unknown>;
}
