/**
 * E3-04 的**内存 access model + 包注册表**：让 Typst 的 `@preview/name:version` 能被解析。
 *
 * 契约来自官方实现（typst-all-in-one 的 `NodeFetchPackageRegistry.resolve`）：
 *   - `resolve(spec)` 收到的 spec 形如 `{ namespace, name, version }`；
 *   - 命中的包要把文件**写进 access model**（`insertFile(path, bytes, mtime)`），然后返回该包的**根路径**；
 *   - 不命中（或非 preview 命名空间）返回 `undefined`，Typst 会据此报"package not found"。
 *
 * 这一层把"包文件 → access model"的映射做成纯内存结构，便于：
 *   - 单测覆盖根路径、mtime、重复插入、命名空间拒绝；
 *   - worker 里直接用（不引入文件系统）。
 */

export type PackageSpecLike = {
  readonly namespace?: string;
  readonly name?: string;
  readonly version?: string;
};

export type MemoryFile = {
  readonly bytes: Uint8Array;
  readonly mtime: Date;
};

export type PackageRoot = `/@memory/packages/${string}`;

/** 包根路径：与官方 `/@memory/fetch/packages/<ns>/<name>/<ver>` 同构，前缀保持 `/@memory/` 以便 Typst 视作内存路径。 */
export const packageRootPath = (namespace: string, name: string, version: string): PackageRoot =>
  `/@memory/packages/${namespace}/${name}/${version}` as PackageRoot;

export class MemoryAccessModel {
  private readonly files = new Map<string, MemoryFile>();

  /** 写入文件；同一路径重复写入以后者为准（与 Typst 的"后写覆盖"一致）。 */
  insertFile(path: string, bytes: Uint8Array, mtime: Date = new Date(0)): void {
    if (typeof path !== "string" || !path.startsWith("/")) {
      throw new TypeError(`path 必须是绝对路径：${JSON.stringify(path)}`);
    }
    const copy = new Uint8Array(bytes);
    this.files.set(path, { bytes: copy, mtime });
  }

  isFile(path: string): boolean {
    return this.files.has(path);
  }

  getMTime(path: string): Date | undefined {
    return this.files.get(path)?.mtime;
  }

  getRealPath(path: string): string | undefined {
    return this.files.has(path) ? path : undefined;
  }

  readAll(path: string): Uint8Array | undefined {
    const file = this.files.get(path);
    return file === undefined ? undefined : new Uint8Array(file.bytes);
  }

  /** 已写入的文件数（调试/断言用）。 */
  get size(): number {
    return this.files.size;
  }

  /** 目录下所有文件路径（用于断言整包插入完整）。 */
  list(prefix: string): readonly string[] {
    return [...this.files.keys()].filter((path) => path.startsWith(prefix)).sort();
  }
}

export type PackageFile = {
  /** 包内相对路径，如 `src/lib.typ`。 */
  readonly path: string;
  readonly bytes: Uint8Array;
};

export type PackageRegistryEntry = {
  readonly spec: { readonly namespace: string; readonly name: string; readonly version: string };
  readonly files: readonly PackageFile[];
  /** 包文件的修改时间（用于 Typst 的增量判断）；缺省用 epoch。 */
  readonly mtime?: Date;
};

/**
 * 包注册表：把预置的包文件在**首次解析时**插入 access model，并缓存根路径。
 * 不支持的命名空间（非 `preview`）以及未知包都返回 `undefined` —— 让 Typst 自己报错，
 * 而不是我们编造一个空包（那会让错误延后到更难理解的地方）。
 */
export class MemoryPackageRegistry {
  private readonly accessModel: MemoryAccessModel;
  private readonly packages = new Map<string, PackageRegistryEntry>();
  private readonly resolved = new Map<string, PackageRoot>();

  constructor(accessModel: MemoryAccessModel) {
    this.accessModel = accessModel;
  }

  static keyOf(spec: PackageSpecLike): string | null {
    const { namespace, name, version } = spec;
    if (typeof namespace !== "string" || typeof name !== "string" || typeof version !== "string") return null;
    if (namespace.length === 0 || name.length === 0 || version.length === 0) return null;
    return `${namespace}/${name}@${version}`;
  }

  register(entry: PackageRegistryEntry): void {
    const key = MemoryPackageRegistry.keyOf(entry.spec);
    if (key === null) throw new TypeError("包 spec 不完整");
    this.packages.set(key, entry);
    this.resolved.delete(key);
  }

  /** 与官方实现同签名：命中返回根路径，未命中返回 undefined。 */
  resolve(spec: PackageSpecLike): PackageRoot | undefined {
    if (spec.namespace !== "preview") return undefined;
    const key = MemoryPackageRegistry.keyOf(spec);
    if (key === null) return undefined;
    const cached = this.resolved.get(key);
    if (cached !== undefined) return cached;
    const entry = this.packages.get(key);
    if (entry === undefined) return undefined;
    const root = packageRootPath(entry.spec.namespace, entry.spec.name, entry.spec.version);
    const mtime = entry.mtime ?? new Date(0);
    for (const file of entry.files) {
      this.accessModel.insertFile(`${root}/${file.path.replace(/^\/+/, "")}`, file.bytes, mtime);
    }
    this.resolved.set(key, root);
    return root;
  }

  /** Typst 侧需要的 access model（传给 `set_access_model`）。 */
  get model(): MemoryAccessModel {
    return this.accessModel;
  }
}
