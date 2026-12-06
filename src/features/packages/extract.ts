/**
 * E3-04 的解包实现：tar（ustar）解析 + gzip 解压，全部在内存里完成，交 `planExtraction` 做安全判定。
 *
 * 为什么自己解析 tar：包体积小、格式简单（ustar 512 字节块），自己解析可以不引入依赖，
 * 而且能**在解出内容前**就拿到路径、大小、是否符号链接——正好是安全判定需要的信息。
 *
 * 安全：解析只读不写；任何结构异常（校验和错误、长度不符、截断）都抛 `ArchiveError`，
 * 由调用方转成用户可见的失败，而不是静默返回半个包。
 */

import {PackageByteLimit,readPackageStream} from "./bounded-stream.ts";
import { defaultExtractionLimits, planExtraction, type ArchiveEntry, type ExtractionLimits, type ExtractionPlan } from "./archive.ts";

export class ArchiveError extends Error {
  readonly code: "truncated" | "bad-checksum" | "bad-header" | "gzip-unavailable" | "gzip-failed" | "gzip-too-large";

  constructor(code: ArchiveError["code"], message: string) {
    super(message);
    this.name = "ArchiveError";
    this.code = code;
  }
}

const BLOCK = 512;

const readString = (block: Uint8Array, offset: number, length: number): string => {
  const slice = block.subarray(offset, offset + length);
  const end = slice.indexOf(0);
  const bytes = end === -1 ? slice : slice.subarray(0, end);
  return new TextDecoder().decode(bytes).trim();
};

const readOctal = (block: Uint8Array, offset: number, length: number): number => {
  const text = readString(block, offset, length).trim();
  if (text.length === 0) return 0;
  // 有些实现用 GNU base-256 表示大文件（高位为 1），这里显式拒绝而不是瞎猜
  if ((block[offset] & 0x80) !== 0) throw new ArchiveError("bad-header", "不支持 base-256 数字编码");
  if (!/^[0-7]+$/.test(text)) throw new ArchiveError("bad-header", `八进制字段非法：${JSON.stringify(text)}`);
  return Number.parseInt(text, 8);
};

const isZeroBlock = (block: Uint8Array): boolean => block.every((byte) => byte === 0);

/** 解析 tar（支持 ustar 前缀字段与普通文件；目录项会被跳过）。 */
type TarEntry = ArchiveEntry & {offset:number};
const parseTarEntries = (bytes: Uint8Array): readonly TarEntry[] => {
  const entries: TarEntry[] = [];
  let offset = 0;
  while (offset + BLOCK <= bytes.byteLength) {
    const header = bytes.subarray(offset, offset + BLOCK);
    if (isZeroBlock(header)) break; // 归档以两个全零块结束，遇到第一个即停止
    // 校验和：把校验和字段当空格后求和，必须等于记录值
    const stored = readOctal(header, 148, 8);
    let sum = 0;
    for (let index = 0; index < BLOCK; index += 1) {
      sum += index >= 148 && index < 156 ? 0x20 : header[index];
    }
    if (stored !== sum) throw new ArchiveError("bad-checksum", `tar 头校验和不符（${stored} != ${sum}）`);

    const name = readString(header, 0, 100);
    const prefix = readString(header, 345, 155);
    const fullPath = prefix.length > 0 ? `${prefix}/${name}` : name;
    const size = readOctal(header, 124, 12);
    const type = String.fromCharCode(header[156] || 0x30);
    const linkName = readString(header, 157, 100);
    offset += BLOCK;
    if (offset + size > bytes.byteLength) throw new ArchiveError("truncated", `条目 ${fullPath} 的内容被截断`);
    if (type === "0" || type === "\u0000") {
      entries.push({ path: fullPath, uncompressedBytes: size, offset });
    } else if (type === "1" || type === "2") {
      entries.push({ path: fullPath, uncompressedBytes: 0, isSymlink: true, offset });
    } else if (type === "5") {
      // 目录：跳过（不产生文件项）
    } else {
      throw new ArchiveError("bad-header", `不支持的 tar 条目类型 ${type}（${fullPath}）；链接名 ${linkName}`);
    }
    offset += Math.ceil(size / BLOCK) * BLOCK;
  }
  return entries;
};

export const parseTar = (bytes:Uint8Array):readonly ArchiveEntry[] =>
  parseTarEntries(bytes).map(({offset:_offset,...entry})=>entry);

// Fixed structural allowance for headers, member padding and directory records.
const overheadBytes=4*1024*1024;
const hardInflateLimit=defaultExtractionLimits.maxTotalBytes+overheadBytes;
export const gunzip = async (bytes: Uint8Array, limit=hardInflateLimit): Promise<Uint8Array> => {
  if(!Number.isSafeInteger(limit)||limit<1||limit>hardInflateLimit)throw new ArchiveError("gzip-too-large","gzip 预算非法");
  const DecompressionStreamCtor = (globalThis as { DecompressionStream?: new (format: "gzip") => unknown }).DecompressionStream;
  if (typeof DecompressionStreamCtor !== "function") {
    throw new ArchiveError("gzip-unavailable", "当前环境没有 DecompressionStream，无法解压 gzip");
  }
  try {
    // 复制到独立的 ArrayBuffer：Uint8Array 的 buffer 可能是 SharedArrayBuffer，不能直接当 BlobPart。
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStreamCtor("gzip") as ReadableWritablePair<Uint8Array,Uint8Array>);
    return await readPackageStream(stream,limit);
  } catch (error) {
    if(error instanceof PackageByteLimit)throw new ArchiveError("gzip-too-large","gzip 解压输出超过预算");
    throw new ArchiveError("gzip-failed", `gzip 解压失败：${error instanceof Error ? error.message : String(error)}`);
  }
};

/**
 * 解包并做安全判定：先解 gzip → 解析 tar → `planExtraction`。
 * 只有全部条目都通过才返回文件列表；否则整体拒绝（不做部分解包）。
 */
export async function extractPackageWithContents(gzipBytes:Uint8Array,limits=defaultExtractionLimits):Promise<{
  plan:ExtractionPlan; contents:ReadonlyMap<string,Uint8Array>;
}> {
  const ceiling=Math.min(hardInflateLimit,limits.maxTotalBytes+overheadBytes);
  let tarBytes:Uint8Array;
  try {tarBytes=await gunzip(gzipBytes,ceiling);}
  catch(error){
    if(error instanceof ArchiveError&&error.code==="gzip-too-large")return {plan:{ok:false,reason:"too-large-total",detail:error.message},contents:new Map()};
    throw error;
  }
  const entries=parseTarEntries(tarBytes);
  const plan=planExtraction(entries,limits);
  const contents=new Map<string,Uint8Array>();
  if(plan.ok===true)for(const [i,file] of plan.files.entries()){
    const {offset}=entries[i];
    contents.set(file.path,tarBytes.subarray(offset,offset+file.bytes));
  }
  return {plan,contents};
}

export const extractPackage = async (gzipBytes:Uint8Array,limits?:ExtractionLimits):Promise<ExtractionPlan> =>
  (await extractPackageWithContents(gzipBytes,limits)).plan;
