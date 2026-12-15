import { throwIfAborted } from "../../libs/abort-compat.ts";
import { buildPortableZip } from "../formula-export/portable-zip.ts";

const maxText = 16 * 1024 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });

function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Unsupported Markdown ZIP");
}

async function readText(data: Blob, size: number, method: number) {
  check(size <= maxText && (method === 0 || method === 8));
  if (method === 0) {
    check(size === data.size);
    return decoder.decode(await data.arrayBuffer());
  }
  const reader = data.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const text = new Uint8Array(size);
  let n = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      text.set(value, n);
      n += value.length;
    }
    check(n === size);
    return decoder.decode(text);
  } finally { await reader.cancel(); }
}

// SiYuan writes single-disk ZIP32 archives, sometimes with data descriptors.
// Slice unchanged members verbatim, so even large attachments stay compressed.
// Never expand, parse or rewrite asset contents.
export async function patchMarkdownZip(zip: Blob, transform: (path: string, text: string, count: number) =>
  Promise<string>, signal: AbortSignal): Promise<Blob | null> {
  check(zip.size >= 22 && zip.size < 0xffffffff);
  const end = new DataView(await zip.slice(-22).arrayBuffer());
  const total = end.getUint16(10, true);
  const start = end.getUint32(16, true);
  check(end.getUint32(0, true) === 0x06054b50 && !end.getUint32(4, true) && !end.getUint16(20, true) &&
    total === end.getUint16(8, true) && total < 65535 && start + end.getUint32(12, true) === zip.size - 22 &&
    end.getUint32(12, true) < maxText);
  const directory = new DataView(await zip.slice(start, -22).arrayBuffer());
  const files: { path: string; offset: number; header: DataView<ArrayBuffer>; md: boolean }[] = [];
  let pos = 0;
  for (let index = 0; index < total; index++) {
    check(directory.getUint32(pos, true) === 0x02014b50);
    const nameLen = directory.getUint16(pos + 28, true);
    const length = 46 + nameLen + directory.getUint16(pos + 30, true) + directory.getUint16(pos + 32, true);
    const header = new DataView(directory.buffer, pos, length);
    const path = decoder.decode(new Uint8Array(directory.buffer, pos + 46, nameLen));
    const md = path.endsWith(".md") && !/(^|\/)assets\//.test(path);
    files.push({ path, header, offset: header.getUint32(42, true), md });
    pos += length;
  }
  check(pos === directory.byteLength);
  files.sort((a, b) => a.offset - b.offset);
  const count = files.filter(file => file.md).length;
  const members: BlobPart[] = [], headers: BlobPart[] = [];
  let written = 0, changed = 0, headerSize = 0;
  for (const [i, file] of files.entries()) {
    throwIfAborted(signal);
    const next = files[i + 1]?.offset ?? start;
    check(file.offset < next && next <= start);
    let { header } = file;
    let member = zip.slice(file.offset, next);
    if (file.md) {
      const local = new DataView(await member.slice(0, 30).arrayBuffer());
      check(local.getUint32(0, true) === 0x04034b50 && !(header.getUint16(8, true) & 1));
      const at = 30 + local.getUint16(26, true) + local.getUint16(28, true);
      const length = header.getUint32(20, true);
      check(at + length <= member.size);
      const text = await readText(member.slice(at, at + length), header.getUint32(24, true), header.getUint16(10, true));
      const updated = await transform(file.path, text, count);
      if (updated !== text) {
        const record = buildPortableZip([{ path: file.path, data: new TextEncoder().encode(updated) }], signal);
        const central = new DataView(record.buffer).getUint32(record.length - 6, true);
        member = new Blob([record.subarray(0, central)]);
        header = new DataView(record.buffer, central, record.length - central - 22);
        changed++;
      }
    }
    header.setUint32(42, written, true);
    members.push(member);
    headers.push(header);
    headerSize += header.byteLength;
    written += member.size;
    check(written + headerSize + 22 < 0xffffffff);
  }
  if (!changed) return null;
  end.setUint32(12, headerSize, true);
  end.setUint32(16, written, true);
  return new Blob([...members, ...headers, end], {type: "application/zip"});
}
