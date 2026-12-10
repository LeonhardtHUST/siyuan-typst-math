import { throwIfAborted } from "../../libs/abort-compat.ts";
const MAX_BYTES = 128 * 1024 * 1024;
const MAX_ENTRIES = 65_534;
const MAX_NAME_BYTES = 65_535;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
const UTF8 = 0x0800;
const DOS_DATE = 0x0021; // 1980-01-01, midnight (DOS time zero)
const BLOCK_SIZE = 64 * 1024;

function checkPath(path: string): void {
  if (path.length === 0 || path.length > MAX_NAME_BYTES || /[\\:*?"<>|\u0000-\u001f\u007f]/u.test(path) || /[\ud800-\udfff]/u.test(path)) {
    throw new Error('Invalid portable ZIP path');
  }
  for (const part of path.split('/')) {
    if (!part || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(part)) {
      throw new Error('Invalid portable ZIP path');
    }
  }
}

/** Write a single-disk ZIP32 archive in input order. The default method is STORE. */
export function buildPortableZip(
  entries: readonly { readonly path: string; readonly data: Uint8Array }[],
  signal?: AbortSignal,
  deflateRaw?: (data: Uint8Array) => Uint8Array,
): Uint8Array<ArrayBuffer> {
  throwIfAborted(signal);
  if (entries.length > MAX_ENTRIES) throw new RangeError('Too many portable ZIP entries');

  const encoder = new TextEncoder();
  const seen = new Set<string>();
  const files: { name: Uint8Array; data: Uint8Array; payload:Uint8Array; method:0|8 }[] = [];
  let centralStart = 0;
  let centralSize = 0;
  let expandedSize = 0;
  for (const { path, data } of entries) {
    throwIfAborted(signal);
    checkPath(path);
    // Avoid collisions when extracting onto case-insensitive or normalization-insensitive disks.
    const key = path.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw new Error('Duplicate portable ZIP path');
    seen.add(key);
    const name = encoder.encode(path);
    if (name.length > MAX_NAME_BYTES) throw new RangeError('Portable ZIP path is too long');
    expandedSize += LOCAL_SIZE + CENTRAL_SIZE + 2*name.length + data.length;
    if (expandedSize + END_SIZE > MAX_BYTES) throw new RangeError('Portable ZIP exceeds 128 MiB');
    const candidate=deflateRaw?.(data);
    const compressed=candidate!==undefined&&candidate.length<data.length;
    const payload=compressed?candidate:data;
    centralStart += LOCAL_SIZE + name.length + payload.length;
    centralSize += CENTRAL_SIZE + name.length;
    files.push({ name, data, payload, method:compressed?8:0 });
  }
  // Sort with a trailing slash so descendants immediately follow their file prefix.
  const prefixes = Array.from(seen, (key) => `${key}/`).sort();
  for (let i = 1; i < prefixes.length; i++) {
    throwIfAborted(signal);
    if (prefixes[i]!.startsWith(prefixes[i - 1]!)) throw new Error('Conflicting portable ZIP paths');
  }

  throwIfAborted(signal);
  const out = new Uint8Array(centralStart + centralSize + END_SIZE);
  const view = new DataView(out.buffer);
  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i++) {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    table[i] = crc;
  }

  const u16 = (offset: number, value: number) => view.setUint16(offset, value, true);
  const u32 = (offset: number, value: number) => view.setUint32(offset, value, true);
  let local = 0;
  let central = centralStart;
  for (const { name, data, payload, method } of files) {
    throwIfAborted(signal);
    const dataStart = local + LOCAL_SIZE + name.length;
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i += BLOCK_SIZE) {
      throwIfAborted(signal);
      const end = Math.min(i + BLOCK_SIZE, data.length);
      if(method===0)out.set(data.subarray(i,end),dataStart+i);
      for (let j=i;j<end;j++) {
        const byte=method===0?out[dataStart+j]!:data[j]!;
        crc=table[(crc^byte)&0xff]!^(crc>>>8);
      }
    }
    crc ^= 0xffffffff;
    if(method===8)out.set(payload,dataStart);

    // The two headers share the same field layout from version-needed through name length.
    const common = (base: number) => {
      u16(base, 20);
      u16(base + 2, UTF8);
      u16(base + 4, method);
      u16(base + 8, DOS_DATE);
      u32(base + 10, crc);
      u32(base + 14, payload.length);
      u32(base + 18, data.length);
      u16(base + 22, name.length);
    };
    u32(local, 0x04034b50);
    common(local + 4);
    out.set(name, local + LOCAL_SIZE);
    u32(central, 0x02014b50);
    u16(central + 4, 20); // Version made by: DOS / 2.0
    common(central + 6);
    u32(central + 42, local);
    out.set(name, central + CENTRAL_SIZE);
    local = dataStart + payload.length;
    central += CENTRAL_SIZE + name.length;
  }
  throwIfAborted(signal);
  u32(central, 0x06054b50);
  u16(central + 8, files.length);
  u16(central + 10, files.length);
  u32(central + 12, centralSize);
  u32(central + 16, centralStart);
  return out;
}
