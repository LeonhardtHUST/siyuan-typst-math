/**
 * Bounded Brotli transport decoder.
 *
 * Chromium's DecompressionStream has no Brotli format, so packed releases ship
 * a small WASM decoder (`vendor/brotli-dec.wasm`, brotli-dec-wasm 2.3.2,
 * MIT OR Apache-2.0). The module is initialized once per realm from bytes the
 * caller fetched from the plugin asset base; decoding is synchronous inside the
 * WASM instance, so output is produced in bounded chunks and the event loop is
 * yielded between large chunks to avoid long main-thread stalls.
 *
 * The decoder never trusts the stream: the caller verifies the transport digest
 * before calling, this module enforces the declared output budget and rejects
 * trailing input, and the caller verifies the reconstructed digest afterwards.
 */
import { BrotliStreamResultCode, DecompressStream, initSync } from "brotli-dec-wasm/web";

/** 4 MiB output chunks keep individual WASM calls short and bound temp memory. */
const outputChunkBytes = 4 * 1024 * 1024;
/** Yield to the event loop after this much decoded output (per asset). */
const yieldAfterBytes = 4 * 1024 * 1024;

let initialization: Promise<void> | null = null;

export class BrotliDecoderError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BrotliDecoderError";
    this.code = code;
  }
}

async function yieldToEventLoop(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Initialize the shared decoder from the caller-provided WASM bytes. Rejects
 * and resets on failure so a retry can use a fresh fetch of the asset.
 */
export function ensureBrotliDecoder(loadWasm: () => Promise<ArrayBuffer>): Promise<void> {
  if (initialization !== null) return initialization;
  initialization = (async () => {
    const bytes = await loadWasm();
    if (bytes.byteLength === 0) throw new BrotliDecoderError("decoder-empty", "Brotli decoder WASM is empty");
    try {
      initSync({ module: new Uint8Array(bytes) });
    } catch (error) {
      throw new BrotliDecoderError(
        "decoder-init-failed",
        `cannot initialize the Brotli decoder: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  })();
  initialization.catch(() => {
    initialization = null;
  });
  return initialization;
}

/** Test-only visibility: forget the initialized instance (e.g. between fixtures). */
export function resetBrotliDecoderForTests(): void {
  initialization = null;
}

/**
 * Decode one Brotli transport into a preallocated `rawSize` buffer.
 * Throws `BrotliDecoderError` for truncation, overflow, trailing bytes and any
 * decoder failure; the caller still verifies the reconstructed SHA-256.
 */
export async function decodeBrotliTransport(
  transport: ArrayBuffer,
  rawSize: number,
  loadWasm: () => Promise<ArrayBuffer>,
): Promise<ArrayBuffer> {
  if (!Number.isSafeInteger(rawSize) || rawSize <= 0) {
    throw new BrotliDecoderError("invalid-size", "Brotli transport requires a positive raw size");
  }
  await ensureBrotliDecoder(loadWasm);
  const input = new Uint8Array(transport);
  const output = new Uint8Array(rawSize);
  const stream = new DecompressStream();
  let inputOffset = 0;
  let outputOffset = 0;
  let sinceYield = 0;
  try {
    for (;;) {
      const remaining = rawSize - outputOffset;
      const capacity = remaining > 0 ? Math.min(remaining, outputChunkBytes) : 1;
      const result = stream.decompress(input.subarray(inputOffset), capacity);
      if (result.buf.byteLength > remaining) {
        throw new BrotliDecoderError("decode-overflow", `Brotli transport exceeds its declared size ${rawSize}`);
      }
      output.set(result.buf, outputOffset);
      outputOffset += result.buf.byteLength;
      inputOffset += result.input_offset;
      if (result.code === BrotliStreamResultCode.ResultSuccess) break;
      if (result.code === BrotliStreamResultCode.NeedsMoreInput && inputOffset >= input.length) {
        throw new BrotliDecoderError("decode-truncated", "Brotli transport ended before the stream completed");
      }
      if (outputOffset >= rawSize && result.code === BrotliStreamResultCode.NeedsMoreOutput) {
        throw new BrotliDecoderError("decode-overflow", `Brotli transport exceeds its declared size ${rawSize}`);
      }
      sinceYield += result.buf.byteLength;
      if (sinceYield >= yieldAfterBytes) {
        sinceYield = 0;
        await yieldToEventLoop();
      }
    }
  } catch (error) {
    if (error instanceof BrotliDecoderError) throw error;
    throw new BrotliDecoderError(
      "decode-failed",
      `Brotli transport cannot be decoded: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    stream.free();
  }
  if (inputOffset !== input.length) {
    throw new BrotliDecoderError("decode-trailing-data", "Brotli transport has unconsumed trailing bytes");
  }
  if (outputOffset !== rawSize) {
    throw new BrotliDecoderError("decode-size-mismatch", `Brotli transport produced ${outputOffset} of ${rawSize} bytes`);
  }
  return output.buffer;
}
