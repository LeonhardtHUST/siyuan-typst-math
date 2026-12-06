/**
 * E3-03 的资源路径判定层：把公式里 `image("…")` / `csv("…")` / `import "…"` 的引用，
 * 解析成工作区内的**规范路径**，或明确拒绝。
 *
 * 验收要求对应：
 *   - 「相对路径可解析」→ `resolveResourcePath` 支持 `./`、`../` 与无前缀写法；
 *   - 「拒绝穿越/越权/远程隐式请求」→ 绝对 URL、协议相对、`data:`、以及解析后逃出根目录一律拒绝；
 *   - 「移动/删除资源能报告」→ `diffResourceRefs` 对比两次解析结果，给出新增/缺失；
 *   - 「内容变化传播缓存和预览失效」→ `resourceFingerprint` 用内容摘要参与缓存键。
 *
 * 这一层不碰文件系统：只做纯路径与字符串处理，便于单测覆盖所有边界。
 */

/** The serialized Worker owns this filename in the formula's virtual directory. */
export const workerMainSourceFilename = "job-0.typ";

export type ResourceRefusal = {
  readonly ok: false;
  readonly reason:
    | "remote-url"
    | "protocol-relative"
    | "data-uri"
    | "absolute-path"
    | "path-traversal"
    | "invalid-reference"
    | "empty-reference";
  readonly reference: string;
};

export type ResourceResolved = {
  readonly ok: true;
  /** 相对工作区根目录的规范路径（POSIX 分隔符，无 `./` 与多余 `..`）。 */
  readonly path: string;
  readonly reference: string;
};

export type ResourceResolution = ResourceResolved | ResourceRefusal;

const normalizeSegments = (segments: readonly string[]): string[] | null => {
  const stack: string[] = [];
  for (const segment of segments) {
    if (segment.length === 0 || segment === ".") continue;
    if (segment === "..") {
      if (stack.length === 0) return null; // 逃出根目录
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack;
};

/**
 * 解析资源引用。
 * `baseDir` 是引用所在文档目录（相对工作区根，例如 `notes/physics`）；根目录用空串或 `/`。
 */
export const resolveResourcePath = (baseDir: string, reference: string): ResourceResolution => {
  const raw = typeof reference === "string" ? reference.trim() : "";
  if (raw.length === 0) return { ok: false, reason: "empty-reference", reference: raw };
  if (/^data:/i.test(raw)) return { ok: false, reason: "data-uri", reference: raw };
  if (/^[\/\\]{2}/.test(raw)) return { ok: false, reason: "protocol-relative", reference: raw };
  if (/[\x00-\x1f\x7f]/.test(raw)) return { ok: false, reason: "invalid-reference", reference: raw };
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    // `http:` / `https:` / `file:` 等：远程或本地绝对 URL 都视为隐式远程请求
    return { ok: false, reason: "remote-url", reference: raw };
  }
  if (raw.startsWith("/") || raw.startsWith("\\")) return { ok: false, reason: "absolute-path", reference: raw };

  const baseSegments = (typeof baseDir === "string" ? baseDir : "")
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment.length > 0);
  const refSegments = raw.replace(/\\/g, "/").split("/");
  // 引用本身允许 `../`，但解析后不能逃出根
  const merged = normalizeSegments([...baseSegments, ...refSegments]);
  if (merged === null) return { ok: false, reason: "path-traversal", reference: raw };
  if (merged.length === 0) return { ok: false, reason: "empty-reference", reference: raw };
  return { ok: true, path: merged.join("/"), reference: raw };
};

const resourceCalls = new Set(["image","csv","read","include","json","toml","yaml","xml"]);
const identifierChar = /[\p{L}\p{N}_-]/u;
const identifierStart = /[\p{L}_]/u;

function afterTrivia(source: string, from: number): number {
  let i=from;
  while (i<source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    if (source.startsWith("//",i)) {
      i+=2; while(i<source.length&&source[i]!=="\r"&&source[i]!=="\n")i++;
      continue;
    }
    if (source.startsWith("/*",i)) {
      i+=2;let depth=1;
      while(i<source.length&&depth>0) {
        if(source.startsWith("/*",i)){i+=2;depth++;}
        else if(source.startsWith("*/",i)){i+=2;depth--;}
        else i++;
      }
      continue;
    }
    break;
  }
  return i;
}

function quotedLiteral(source: string, start: number): {end:number;path:string|null} {
  let value="", valid=true;
  for(let i=start+1;i<source.length;i++){
    const ch=source[i];
    if(ch==='"') return {end:i+1,path:valid?value:null};
    if(ch==='\\'){
      const next=source[++i];
      if(next==='\\'||next==='"') value+=next;
      else valid=false; // not part of the supported literal path subset
    } else value+=ch;
  }
  return {end:source.length,path:null};
}

/** Ordered deduplicated literal references only. No evaluator or dynamic paths.
 * This is a lexical pass, not a parser of Typst markup/code ownership. */
export type ResourceLiteral = Readonly<{path:string; module:boolean}>;
export const collectResourceLiterals = (source: string): readonly ResourceLiteral[] => {
  if (typeof source !== "string" || source.length===0) return [];
  const found = new Map<string,boolean>();
  let i=0;
  while((i=afterTrivia(source,i))<source.length){
    const char=source[i];
    if(char==='"'){i=quotedLiteral(source,i).end;continue;}
    if(char==='\\'){i+=2;continue;}
    if(char==='`'){
      const start=i;
      while(source[i]==='`')i++;
      const count=i-start;
      while(i<source.length){
        if(source[i]!=='`'){i++;continue;}
        const run=i;
        while(source[i]==='`')i++;
        if(i-run===count)break;
      }
      continue;
    }
    const cp=String.fromCodePoint(source.codePointAt(i)!);
    if(!identifierStart.test(cp)){i+=cp.length;continue;}
    const start=i;
    i+=cp.length;
    while(i<source.length){
      const next=String.fromCodePoint(source.codePointAt(i)!);
      if(!identifierChar.test(next))break;
      i+=next.length;
    }
    const name=source.slice(start,i);
    if (!resourceCalls.has(name) && name!=="import") continue;
    let arg=afterTrivia(source,i);
    const call=source[arg]==='(' && resourceCalls.has(name);
    if(call) arg=afterTrivia(source,arg+1);
    else if(name!=="import"&&name!=="include") continue;
    if(source[arg]!=='"')continue;
    // Do not discover apparent resource calls inside that string on the next pass.
    const literal=quotedLiteral(source,arg);
    i=literal.end;
    const next=source[afterTrivia(source,i)];
    if(call ? next!==','&&next!==')' : next==='+'||next==='.') continue;
    if(literal.path!==null)found.set(literal.path, (found.get(literal.path) ?? false) || name==="import" || name==="include");
  }
  return [...found].map(([path,module])=>({path,module}));
};

export const collectResourceRefs = (source: string): readonly string[] => collectResourceLiterals(source).map(({path})=>path);

/** 一次性解析源码里的全部引用；返回成功与拒绝两组。 */
export const resolveSourceResources = (
  baseDir: string,
  source: string,
): { readonly resolved: readonly ResourceResolved[]; readonly refused: readonly ResourceRefusal[] } => {
  const resolved: ResourceResolved[] = [];
  const refused: ResourceRefusal[] = [];
  for (const reference of collectResourceRefs(source)) {
    const outcome = resolveResourcePath(baseDir, reference);
    // `ok` 是字面量判别字段；TS 在 `else` 分支需要显式否定收窄（strict 下 `!outcome.ok` 更可靠）。
    if (outcome.ok === true) resolved.push(outcome);
    else refused.push(outcome);
  }
  return { resolved, refused };
};

/**
 * 对比两次引用集合，报告新增与缺失（"移动/删除资源能报告"）。
 * `present` 由调用方用实际存在的文件列表判断。
 */
export const diffResourceRefs = (
  previous: readonly string[],
  next: readonly string[],
): { readonly added: readonly string[]; readonly removed: readonly string[] } => {
  const before = new Set(previous);
  const after = new Set(next);
  const added = next.filter((path) => !before.has(path));
  const removed = previous.filter((path) => !after.has(path));
  return { added, removed };
};

/**
 * 资源指纹：内容变化即失效。
 * 只用 size + 摘要（调用方传入），避免把整份文件塞进缓存键。
 */
export const resourceFingerprint = (
  entries: readonly { readonly path: string; readonly size: number; readonly digest: string }[],
): string =>
  [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((entry) => `${entry.path}:${entry.size}:${entry.digest}`)
    .join("|");
