/**
 * LaTeX → Typst 转换（E3-02 的 LaTeX→Typst 方向）。
 *
 * 只在声明的子集内转换（见 subset.ts）。任何不在子集里的构造——未知命令、未支持的环境、
 * 宏定义、`$`/`#`、括号不配对——都会让整次转换**拒绝**并返回原文，绝不产出"看起来转了但语义变了"
 * 的结果。不可逆构造（如 \left/\right）会转换但附带 non-equivalence 说明。
 */
import {
  excludedLatex,
  structuralSubset,
  supportedDelimiters,
  supportedEnvironments,
  symbolTable,
} from "./subset.ts";

export type ConversionChange = {
  /** 对应的子集条目 id（符号类为 `symbol:<name>`）。 */
  readonly id: string;
  /** 在输入中的起止（UTF-16 下标，左闭右开）。 */
  readonly from: number;
  readonly to: number;
  readonly latex: string;
  readonly typst: string;
};

export type ConversionNote = {
  readonly id: string;
  readonly message: string;
};

export type ConversionOutcome =
  | {
    readonly status: "converted";
    readonly source: string;
    readonly changes: readonly ConversionChange[];
    readonly notes: readonly ConversionNote[];
  }
  | {
    readonly status: "refused";
    /** 面向用户的拒绝原因（含具体构造）。 */
    readonly reason: string;
    /** 触发拒绝的位置（UTF-16 下标）；0 表示与位置无关。 */
    readonly position: number;
    /** 原文，调用方据此"失败留原文"。 */
    readonly source: string;
  };

class Refusal extends Error {
  readonly position: number;

  constructor(reason: string, position: number) {
    super(reason);
    this.position = position;
  }
}

type Node =
  | { kind: "text"; text: string }
  | { kind: "symbol"; name: string; id: string }
  | { kind: "call"; name: string; args: Node[][]; id: string }
  | { kind: "script"; base: Node; sup: Node[] | null; sub: Node[] | null }
  | { kind: "delim"; left: string; right: string; body: Node[]; id: string }
  | { kind: "env"; name: string; rows: Node[][][]; id: string };

const lossNotes: ReadonlyMap<string, string> = new Map(
  structuralSubset
    .filter((entry) => !entry.reversible && entry.loss !== null)
    .map((entry) => [entry.id, entry.loss as string]),
);

class Parser {
  private index = 0;

  private readonly source: string;

  private readonly changes: ConversionChange[] = [];

  private readonly notes = new Map<string, string>();

  constructor(source: string) {
    this.source = source;
  }

  get position(): number {
    return this.index;
  }

  parseDocument(): Node[] {
    const nodes = this.parseSequence(new Set());
    if (this.index < this.source.length) {
      throw new Refusal(`无法解析的剩余输入: ${this.source.slice(this.index, this.index + 12)}`, this.index);
    }
    return nodes;
  }

  /** 解析一段序列，遇到任一终止符（`}`、`\right`、`\end`、`&`、`\\`）就停。 */
  private parseSequence(stops: ReadonlySet<string>): Node[] {
    const nodes: Node[] = [];
    while (this.index < this.source.length) {
      const rest = this.source.slice(this.index);
      if (stops.has("brace") && rest.startsWith("}")) return nodes;
      if (stops.has("right") && /^\\right\b/.test(rest)) return nodes;
      if (stops.has("end") && /^\\end\{/.test(rest)) return nodes;
      if (stops.has("amp") && rest.startsWith("&")) return nodes;
      if (stops.has("bracket") && rest.startsWith("]")) return nodes;
      if (stops.has("row") && rest.startsWith("\\\\")) return nodes;

      const ch = this.source[this.index];
      if (ch === "}") throw new Refusal("多余的右花括号", this.index);
      if (ch === "$") throw new Refusal("不接受 $$ 或 $：转换只处理公式内容本身", this.index);
      if (ch === "#") throw new Refusal("Typst 的 # 有特殊语义，含 # 的源不转换", this.index);

      if (ch === "\\") {
        const node = this.parseCommand();
        nodes.push(this.attachScripts(node));
        continue;
      }
      if (ch === "{") {
        this.index += 1;
        const inner = this.parseSequence(new Set(["brace"]));
        if (this.source[this.index] !== "}") throw new Refusal("花括号未闭合", this.index);
        this.index += 1;
        nodes.push(...inner);
        continue;
      }
      if (ch === "^" || ch === "_") {
        nodes.push(...this.parseScriptTail(nodes.pop() ?? null));
        continue;
      }
      if (/\s/.test(ch)) {
        this.index += 1;
        continue;
      }
      nodes.push(this.parseTextRun());
    }
    return nodes;
  }

  private parseTextRun(): Node {
    const start = this.index;
    while (this.index < this.source.length) {
      const ch = this.source[this.index];
      if (ch === "\\" || ch === "{" || ch === "}" || ch === "^" || ch === "_" || ch === "$" || ch === "#" || /\s/.test(ch)) break;
      if (ch === "&" || ch === "]") break;
      this.index += 1;
    }
    if (this.index === start) {
      // 单个 & 或 \\ 之类的分隔符在当前位置是语法错误（只有在环境里才被消费）。
      throw new Refusal(`不允许的字符: ${this.source[this.index]}`, this.index);
    }
    return { kind: "text", text: this.source.slice(start, this.index) };
  }

  /** 解析 `^`/`_` 序列；base 为空时不合法。 */
  private parseScriptTail(base: Node | null): Node[] {
    if (base === null || base.kind === "script") {
      throw new Refusal("上下标缺少基底", this.index);
    }
    let sup: Node[] | null = null;
    let sub: Node[] | null = null;
    while (this.index < this.source.length) {
      const ch = this.source[this.index];
      if (ch !== "^" && ch !== "_") break;
      this.index += 1;
      const operand = this.parseScriptOperand();
      if (ch === "^") {
        if (sup !== null) throw new Refusal("重复的上标", this.index);
        sup = operand;
      } else {
        if (sub !== null) throw new Refusal("重复的下标", this.index);
        sub = operand;
      }
    }
    return [{ kind: "script", base, sup, sub }];
  }

  private parseScriptOperand(): Node[] {
    while (this.index < this.source.length && /\s/.test(this.source[this.index])) this.index += 1;
    if (this.index >= this.source.length) throw new Refusal("上下标缺少内容", this.index);
    const ch = this.source[this.index];
    if (ch === "{") {
      this.index += 1;
      const inner = this.parseSequence(new Set(["brace"]));
      if (this.source[this.index] !== "}") throw new Refusal("上下标花括号未闭合", this.index);
      this.index += 1;
      return inner;
    }
    if (ch === "\\") return [this.parseCommand()];
    const start = this.index;
    this.index += 1;
    return [{ kind: "text", text: this.source.slice(start, this.index) }];
  }

  /** 指令后若紧跟 ^/_，把它并入脚本节点。 */
  private attachScripts(node: Node): Node {
    while (this.index < this.source.length) {
      const ch = this.source[this.index];
      if (ch !== "^" && ch !== "_") break;
      return this.parseScriptTail(node)[0];
    }
    return node;
  }

  private readCommandName(): string {
    // 调用方已经消费掉反斜杠，这里从当前下标读名字。
    const start = this.index;
    let end = start;
    if (end < this.source.length && /[A-Za-z]/.test(this.source[end])) {
      while (end < this.source.length && /[A-Za-z]/.test(this.source[end])) end += 1;
    } else if (end < this.source.length) {
      end += 1;
    }
    const name = this.source.slice(start, end);
    this.index = end;
    return name;
  }

  private parseCommand(): Node {
    const start = this.index;
    this.index += 1;
    const name = this.readCommandName();
    if (name.length === 0) throw new Refusal("孤立的反斜杠", start);

    const excluded = excludedLatex.get(name);
    if (excluded !== undefined) {
      throw new Refusal(`不支持的 LaTeX 命令 \\${name}：${excluded}`, start);
    }

    if (name === "begin") return this.parseEnvironment(start);
    if (name === "left") return this.parseDelimiter(start);
    if (name === "right") throw new Refusal("\\right 没有对应的 \\left", start);

    if (name === "frac") {
      const numerator = this.parseBracedArgument(start, "\\frac 的第一个参数");
      const denominator = this.parseBracedArgument(start, "\\frac 的第二个参数");
      return this.record({ kind: "call", id: "frac", name: "frac", args: [numerator, denominator] }, start, "frac");
    }

    if (name === "sqrt") {
      let root: Node[] | null = null;
      if (this.source[this.index] === "[") {
        this.index += 1;
        root = this.parseSequence(new Set(["bracket"]));
        if (this.source[this.index] !== "]") throw new Refusal("\\sqrt 的可选参数未闭合", this.index);
        this.index += 1;
      }
      const body = this.parseBracedArgument(start, "\\sqrt 的参数");
      if (root === null) {
        return this.record({ kind: "call", id: "sqrt", name: "sqrt", args: [body] }, start, "sqrt");
      }
      return this.record({ kind: "call", id: "root", name: "root", args: [root, body] }, start, "root");
    }

    if (name === "text") {
      const raw = this.parseRawBracedArgument(start, "\\text 的参数");
      return this.record({ kind: "call", id: "text", name: "text", args: [[{ kind: "text", text: raw }]] }, start, "text");
    }

    if (name === "overset" || name === "underset") {
      const mark = this.parseBracedArgument(start, `\\${name} 的第一个参数`);
      const body = this.parseBracedArgument(start, `\\${name} 的第二个参数`);
      // 空参数会产出 `attach(b, t: )` 这种非法 Typst（真机编译报错），必须拒绝而不是标成可替换。
      const isEmpty = (nodes: readonly Node[]): boolean =>
        nodes.length === 0 || nodes.every((node) => node.kind === "text" && node.text.trim().length === 0);
      if (isEmpty(mark) || isEmpty(body)) {
        throw new Refusal(`\\${name} 的参数不能为空`, start);
      }
      const argName = name === "overset" ? "t" : "b";
      const nodes: Node[] = [
        { kind: "text", text: `${argName}:` },
        ...mark,
      ];
      return this.record({ kind: "call", id: name, name: "attach", args: [body, nodes] }, start, name);
    }

    const symbol = symbolTable.get(name);
    if (symbol !== undefined) {
      return this.record({ kind: "symbol", id: `symbol:${name}`, name: symbol }, start, null);
    }

    if (name === "," || name === ";" || name === " " || name === "quad" || name === "qquad") {
      // 薄空白在 Typst 里不是显式命令；保留为普通空格。
      return { kind: "text", text: " " };
    }
    if (name === "\\") {
      throw new Refusal("行分隔 \\\\ 只能出现在矩阵/cases 环境内部", start);
    }
    if (name === "{" || name === "}" || name === "%" || name === "$" || name === "&" || name === "#" || name === "_") {
      throw new Refusal(`转义字符 \\${name} 不在子集内`, start);
    }

    throw new Refusal(`不支持的 LaTeX 命令 \\${name}（不在声明的子集内）`, start);
  }

  private parseEnvironment(start: number): Node {
    const name = this.parseRawBracedArgument(start, "\\begin 的环境名");
    if (!supportedEnvironments.has(name)) {
      throw new Refusal(`不支持的环境 ${name}：只支持 pmatrix / bmatrix / cases`, start);
    }
    const rows: Node[][][] = [];
    let cells: Node[][] = [];
    while (true) {
      const cell = this.parseSequence(new Set(["amp", "row", "end"]));
      cells.push(cell);
      if (this.index >= this.source.length) throw new Refusal(`环境 ${name} 未闭合`, start);
      if (this.source.startsWith("&", this.index)) {
        this.index += 1;
        continue;
      }
      if (this.source.startsWith("\\\\", this.index)) {
        this.index += 2;
        rows.push(cells);
        cells = [];
        continue;
      }
      if (/^\\end\{/.test(this.source.slice(this.index))) {
        rows.push(cells);
        this.index += 5; // 跳过 \end{（花括号已被消费，所以直接读到 }）
        const nameStart = this.index;
        while (this.index < this.source.length && this.source[this.index] !== "}") this.index += 1;
        if (this.source[this.index] !== "}") throw new Refusal("\\end 的环境名未闭合", nameStart);
        const endName = this.source.slice(nameStart, this.index);
        this.index += 1;
        if (endName !== name) throw new Refusal(`\\begin{${name}} 与 \\end{${endName}} 不匹配`, start);
        break;
      }
      throw new Refusal(`环境 ${name} 内出现未预期内容`, this.index);
    }
    const id = name;
    return this.record({ kind: "env", id, name, rows }, start, id);
  }

  private parseDelimiter(start: number): Node {
    while (this.index < this.source.length && /\s/.test(this.source[this.index])) this.index += 1;
    const left = this.readDelimiterToken(start);
    const body = this.parseSequence(new Set(["right"]));
    if (!/^\\right\b/.test(this.source.slice(this.index))) {
      throw new Refusal("\\left 没有对应的 \\right", start);
    }
    this.index += "\\right".length;
    while (this.index < this.source.length && /\s/.test(this.source[this.index])) this.index += 1;
    const right = this.readDelimiterToken(start);
    if (left !== right && !(left === "(" && right === ")") && !(left === "[" && right === "]") && !(left === "|" && right === "|") && !(left === "{" && right === "}")) {
      throw new Refusal(`不支持的定界符组合 \\left${left} ... \\right${right}`, start);
    }
    const id = left === "("
      ? "left-right-paren"
      : left === "["
        ? "left-right-bracket"
        : left === "|"
          ? "left-right-bar"
          : left === "{"
            ? "left-right-brace"
            : "";
    if (id === "") throw new Refusal(`不支持的定界符 \\left${left}`, start);
    return this.record({ kind: "delim", id, left, right, body }, start, id);
  }

  private readDelimiterToken(start: number): string {
    if (this.index >= this.source.length) throw new Refusal("缺少定界符", start);
    const ch = this.source[this.index];
    if (ch === "\\") {
      const name = this.source.slice(this.index, this.index + 2);
      if (!supportedDelimiters.has(name)) throw new Refusal(`不支持的定界符 ${name}`, this.index);
      this.index += 2;
      return supportedDelimiters.get(name) as string;
    }
    if (!supportedDelimiters.has(ch)) throw new Refusal(`不支持的定界符 ${ch}`, this.index);
    this.index += 1;
    return supportedDelimiters.get(ch) as string;
  }

  private parseBracedArgument(start: number, what: string): Node[] {
    while (this.index < this.source.length && /\s/.test(this.source[this.index])) this.index += 1;
    if (this.source[this.index] !== "{") throw new Refusal(`${what} 需要花括号参数`, start);
    this.index += 1;
    const inner = this.parseSequence(new Set(["brace"]));
    if (this.source[this.index] !== "}") throw new Refusal(`${what} 花括号未闭合`, this.index);
    this.index += 1;
    return inner;
  }

  private parseRawBracedArgument(start: number, what: string): string {
    while (this.index < this.source.length && /\s/.test(this.source[this.index])) this.index += 1;
    if (this.source[this.index] !== "{") throw new Refusal(`${what} 需要花括号参数`, start);
    this.index += 1;
    const begin = this.index;
    let depth = 1;
    while (this.index < this.source.length) {
      const ch = this.source[this.index];
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          const raw = this.source.slice(begin, this.index);
          this.index += 1;
          return raw;
        }
      }
      this.index += 1;
    }
    throw new Refusal(`${what} 花括号未闭合`, start);
  }

  private record<T extends Node>(node: T, start: number, subsetId: string | null): T {
    if (subsetId !== null) {
      const loss = lossNotes.get(subsetId);
      if (loss !== undefined) this.notes.set(subsetId, loss);
      this.changes.push({
        id: subsetId,
        from: start,
        to: this.index,
        latex: this.source.slice(start, this.index),
        // 逐项记录的 typst 必须是该构造真正的转换结果（供 UI 高亮/对比），不是占位。
        typst: emitNode(node),
      });
    } else if (node.kind === "symbol") {
      this.changes.push({
        id: node.id,
        from: start,
        to: this.index,
        latex: this.source.slice(start, this.index),
        typst: node.name,
      });
    }
    return node;
  }

  currentChanges(): ConversionChange[] {
    return this.changes;
  }

  currentNotes(): ConversionNote[] {
    return [...this.notes.entries()].map(([id, message]) => ({ id, message }));
  }
}

const emitNodes = (nodes: readonly Node[]): string => {
  const parts: string[] = [];
  for (const node of nodes) {
    const text = emitNode(node);
    if (text.length === 0) continue;
    parts.push(text);
  }
  return parts.join(" ");
};

const emitScriptOperand = (nodes: readonly Node[]): string => {
  if (nodes.length === 1) {
    const only = nodes[0];
    if (only.kind === "text" && only.text.length === 1) return only.text;
    if (only.kind === "symbol") return only.name;
  }
  // 规范形：`^(a+b)` 而不是 `^(a + b)`，与反向转换的 `x^{a+b}` 对齐，保证往返稳定。
  return `(${nodes.map((node) => emitNode(node)).join("")})`;
};

/**
 * Typst 里 `ab` 是**一个**标识符（未定义就报错），LaTeX 里 `ab` 是两个变量的并置。
 * 因此字母串必须逐字符拆开写成 `a b`；数字、运算符等保持原样（`123` 仍是 123）。
 */
const splitLetterRun = (text: string): string =>
  text.replace(/[A-Za-z]{2,}/g, (run) => run.split("").join(" "));

const emitNode = (node: Node): string => {
  switch (node.kind) {
    case "text":
      return splitLetterRun(node.text);
    case "symbol":
      return node.name;
    case "call":
      if (node.id === "text") {
        const inner = node.args[0].map((item) => (item.kind === "text" ? item.text : emitNode(item))).join("");
        // Typst 字符串用双引号；内嵌双引号/反斜杠需要转义，转义后语义仍等价。
        return `"${inner.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
      }
      return `${node.name}(${node.args.map((arg) => emitNodes(arg)).join(", ")})`;
    case "script": {
      let out = emitNode(node.base);
      if (node.sub !== null) out += `_${emitScriptOperand(node.sub)}`;
      if (node.sup !== null) out += `^${emitScriptOperand(node.sup)}`;
      return out;
    }
    case "delim":
      return `${node.left}${emitNodes(node.body)}${node.right}`;
    case "env": {
      if (node.name === "cases") {
        // 真机验证：`cases(a, cond; b, cond)` 会报 "expected content, found array"；
        // 正确写法是用 `&` 分隔同一行的两列，行与行之间用逗号。
        const cases = node.rows.map((cells) => cells.map((cell) => emitNodes(cell)).join(" & ")).join(", ");
        return `cases(${cases})`;
      }
      const rows = node.rows
        .map((cells) => cells.map((cell) => emitNodes(cell)).join(", "))
        .join("; ");
      if (node.name === "bmatrix") return `mat(delim: "[", ${rows})`;
      return `mat(${rows})`;
    }
    default:
      return "";
  }
};

/**
 * 转换一条公式。失败时返回 `status: "refused"` 与原文，调用方据此"失败留原文"。
 */
export const convertLatexToTypst = (source: string): ConversionOutcome => {
  if (typeof source !== "string") {
    return { status: "refused", reason: "输入不是字符串", position: 0, source: "" };
  }
  if (source.trim().length === 0) {
    return { status: "refused", reason: "公式内容为空", position: 0, source };
  }
  const parser = new Parser(source);
  try {
    const nodes = parser.parseDocument();
    const body = emitNodes(nodes);
    const changes = parser.currentChanges();
    return { status: "converted", source: body, changes, notes: parser.currentNotes() };
  } catch (error) {
    if (error instanceof Refusal) {
      return { status: "refused", reason: error.message, position: error.position, source };
    }
    return {
      status: "refused",
      reason: `转换器内部错误: ${error instanceof Error ? error.message : String(error)}`,
      position: parser.position,
      source,
    };
  }
};
