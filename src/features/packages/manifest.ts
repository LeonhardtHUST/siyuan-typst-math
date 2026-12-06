/**
 * E3-04 的 `typst.toml` 解析（只解析包需要的最小字段）与 entrypoint 校验。
 *
 * 为什么自己解析而不是引入 TOML 库：包里只有 `[package]` 一节、值为字符串/数字，
 * 自己解析几十行就够；同时能在**插入 access model 之前**发现"entrypoint 指向不存在的文件"
 * 这类问题，而不是等 Typst 在编译时报一句难懂的话。
 */

export type TypstManifest = {
  readonly name: string | null;
  readonly version: string | null;
  /** 包入口（相对包根）；缺省为 `lib.typ`（与 Typst 约定一致）。 */
  readonly entrypoint: string;
};

export type ManifestParse =
  | { readonly ok: true; readonly manifest: TypstManifest }
  | { readonly ok: false; readonly reason: "missing-package-section" | "bad-line" | "bad-entrypoint"; readonly detail: string };

const defaultEntrypoint = "lib.typ";
const trimTomlComment = (text:string):string => {
  let quote:string|null=null;
  for(let i=0;i<text.length;i++){
    const char=text[i];
    if(quote==='"'&&char==='\\'){i++;continue;}
    if(quote!==null){if(char===quote)quote=null;continue;}
    if(char==='"'||char==="'")quote=char;
    else if(char==='#')return text.slice(0,i).trim();
  }
  return text.trim();
};

type ArrayPosition="item"|"separator"|"closed"|"invalid";
/** The Universe package metadata uses ordinary arrays of strings, including across lines. */
const consumeStringArray=(line:string,position:ArrayPosition):ArrayPosition=>{
  const stringValue=/"(?:[^"\\]|\\.)*"|'[^']*'/y;
  for(let at=0;at<line.length;){
    if(/\s/.test(line[at])){at++;continue;}
    if(line[at]==="]")return line.slice(at+1).trim()===""?"closed":"invalid";
    if(position==="separator"){
      if(line[at]!==",")return "invalid";
      position="item";at++;continue;
    }
    stringValue.lastIndex=at;
    if(stringValue.exec(line)===null)return "invalid";
    at=stringValue.lastIndex;
    position="separator";
  }
  return position;
};

/** Parse known package fields and bounded metadata forms; not a general TOML parser. */
export const parseTypstToml = (text: string): ManifestParse => {
  if (typeof text !== "string") return { ok: false, reason: "missing-package-section", detail: "typst.toml 内容为空" };
  let section = "";
  let sawPackage = false;
  const values = new Map<string, string>();
  let arrayPosition:ArrayPosition|null=null;
  const lines = text.split(/\r?\n/);
  for (const [index, rawLine] of lines.entries()) {
    const line = trimTomlComment(rawLine);
    if (line.length === 0) continue;
    if(arrayPosition!==null){
      const next=consumeStringArray(line,arrayPosition);
      if(next==="invalid")return {ok:false,reason:"bad-line",detail:`第 ${index+1} 行不是字符串数组项`};
      arrayPosition=next==="closed"?null:next;
      continue;
    }
    const sectionMatch = /^\[([A-Za-z0-9_.-]+)\]$/.exec(line);
    if (sectionMatch !== null) {
      section = sectionMatch[1];
      if (section === "package") {
        if (sawPackage) return {ok:false,reason:"bad-line",detail:"重复 [package] 节"};
        sawPackage = true;
      }
      continue;
    }
    const pair = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
    if (pair === null) {
      return { ok: false, reason: "bad-line", detail: `第 ${index + 1} 行无法解析：${JSON.stringify(rawLine)}` };
    }
    if (section !== "package") continue; // 其它节不参与判定
    if (values.has(pair[1])) return {ok:false,reason:"bad-line",detail:`重复字段 ${pair[1]}`};
    const rawValue = pair[2].trim();
    const identityField=pair[1]==="name"||pair[1]==="version"||pair[1]==="entrypoint";
    const quoted = /^"([^"\\]*)"$/.exec(rawValue) ?? /^'([^']*)'$/.exec(rawValue);
    if (quoted !== null) {
      values.set(pair[1], quoted[1]);
      continue;
    }
    if(identityField)return {ok:false,reason:"bad-line",detail:`${pair[1]} 必须是单行字符串`};
    if (/^-?\d+(\.\d+)?$/.test(rawValue) || rawValue === "true" || rawValue === "false" || /^"(?:[^"\\]|\\.)*"$/.test(rawValue)) {
      values.set(pair[1], rawValue);
      continue;
    }
    if(rawValue.startsWith("[")){
      const next=consumeStringArray(rawValue.slice(1),"item");
      if(next==="invalid")return {ok:false,reason:"bad-line",detail:`第 ${index+1} 行不是字符串数组`};
      values.set(pair[1],"");
      arrayPosition=next==="closed"?null:next;
      continue;
    }
    if (/^\{.*\}$/.test(rawValue)) {
      values.set(pair[1], rawValue);
      continue;
    }
    return { ok: false, reason: "bad-line", detail: `第 ${index + 1} 行的值不是字符串或数字：${JSON.stringify(rawValue)}` };
  }
  if(arrayPosition!==null)return {ok:false,reason:"bad-line",detail:"字符串数组未闭合"};
  if (!sawPackage) return { ok: false, reason: "missing-package-section", detail: "缺少 [package] 节" };
  const entrypoint = values.get("entrypoint") ?? defaultEntrypoint;
  // entrypoint 必须是包内相对路径，且不能逃出包根（与解包层同一口径）
  const parts: string[] = [];
  for (const part of entrypoint.replace(/\\/g, "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return {ok:false,reason:"bad-entrypoint",detail:"entrypoint 不接受上级目录"};
    parts.push(part);
  }
  const normalized = parts.join("/");
  if (normalized.length === 0 || /^[\/\\]|^[a-z]:|[\x00-\x1f]/i.test(entrypoint)) {
    return { ok: false, reason: "bad-entrypoint", detail: `entrypoint 必须是包内相对路径：${JSON.stringify(entrypoint)}` };
  }
  return {
    ok: true,
    manifest: {
      name: values.get("name") ?? null,
      version: values.get("version") ?? null,
      entrypoint: normalized,
    },
  };
};

export type EntrypointCheck =
  | { readonly ok: true; readonly entrypoint: string }
  | { readonly ok: false; readonly reason: "missing-manifest" | "missing-entrypoint" | "manifest-identity"; readonly detail: string };

/**
 * 校验包里的 entrypoint 确实存在。
 * `files` 是包内文件相对路径列表（与 access model 里的路径一致）。
 */
export const checkEntrypoint = (
  files: readonly string[],
  tomlText: string | null,
  expected?: Readonly<{name:string;version:string}>,
): EntrypointCheck => {
  if (tomlText === null) {
    if (expected) return {ok:false,reason:"missing-manifest",detail:"锁定安装需要 typst.toml"};
    // 没有 typst.toml 时退回 Typst 的默认约定：lib.typ
    return files.includes(defaultEntrypoint)
      ? { ok: true, entrypoint: defaultEntrypoint }
      : { ok: false, reason: "missing-manifest", detail: `没有 typst.toml，也没有默认的 ${defaultEntrypoint}` };
  }
  const parsed = parseTypstToml(tomlText);
  if (parsed.ok !== true) {
    return { ok: false, reason: "missing-manifest", detail: `typst.toml 无法解析：${parsed.detail}` };
  }
  const entrypoint = parsed.manifest.entrypoint;
  if (files.includes(entrypoint) && expected && (parsed.manifest.name!==expected.name || parsed.manifest.version!==expected.version)) {
    return {ok:false,reason:"manifest-identity",detail:"typst.toml 中的包名或精确版本与所填身份不一致"};
  }
  return files.includes(entrypoint)
    ? { ok: true, entrypoint }
    : { ok: false, reason: "missing-entrypoint", detail: `entrypoint ${entrypoint} 不在包内文件里（现有：${files.join("、")}）` };
};
