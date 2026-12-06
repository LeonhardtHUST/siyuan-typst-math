/**
 * Typst → LaTeX 转换（E3-02 的 Typst→LaTeX 方向）。
 *
 * 与 latex-to-typst.ts 共用同一份声明子集（subset.ts）。只识别子集内的构造：
 * 已知函数（frac/sqrt/root/mat/cases/attach）、符号名、字符串、上下标、括号组。
 * 其它一律拒绝并原样返回输入。
 *
 * 往返约定：**以 Typst 为规范形**。latex→typst→latex→typst 应稳定（可逆子集），
 * 不可逆构造（left/right 尺寸选择）在转换时附 non-equivalence 提示。
 */
import { structuralSubset, symbolTable } from "./subset.ts";
import type { ConversionNote, ConversionOutcome } from "./latex-to-typst.ts";

type Operand = [Node, ...Node[]];
type CallNode =
  | { kind: "call"; name: "sqrt"; args: [Operand] }
  | { kind: "call"; name: "frac" | "root"; args: [Operand, Operand] }
  | { kind: "call"; name: "attach"; args: [Operand, Operand]; direction: "t" | "b" };

type Node =
  | { kind: "text"; text: string }
  | { kind: "quoted"; text: string }
  | { kind: "symbol"; latex: string }
  | CallNode
  | { kind: "script"; base: Node; sup: Node[] | null; sub: Node[] | null }
  | { kind: "delim"; left: string; right: string; body: Node[]; id: string }
  | { kind: "env"; name: string; rows: Node[][][] };

/**
 * 两字符运算符 → 等价的 LaTeX 命令。
 * 直接原样输出会改变语义（LaTeX 里 `<=` 是"小于号 + 等号"，不是 ≤），
 * 因此要么映射到标准命令，要么拒绝——不允许"看起来转换成功但语义变了"。
 */
// 值不带反斜杠：symbol 节点由 emitNode 统一加 `\` 前缀。
const operatorToLatex: Readonly<Record<string, string>> = {
  "<=": "le",
  ">=": "ge",
  "!=": "ne",
  "->": "to",
  "=>": "Rightarrow",
  "+-": "pm",
  "==>": "Longrightarrow",
  "<==": "Longleftarrow",
  "-->": "longrightarrow",
  "<=>": "Longleftrightarrow",
};

/** 无法一一对应的运算符：明确拒绝，不猜。 */
const unmappableOperators: ReadonlySet<string> = new Set([":=", "..", "--", "<==="]);

/** Typst 里的多字符运算符（顺序敏感：先匹配两字符，再回落到单字符）。 */
const multiCharOperators: ReadonlySet<string> = new Set([">=", "<=", "!=", "=>", "->", "==", ":=", "..", "+-", "--"]);

/** 三字符运算符必须在两字符之前匹配，否则 `==>` 会被拆成 `==` + `>`。 */
const threeCharOperators: ReadonlySet<string> = new Set(["==>", "-->", "<=>", "<===", "<=="]);

/** 供测试做"类级"断言：所有会被整体识别的多字符运算符，必须在映射或拒绝集里。 */
export const operatorCoverage = {
  // `==` 单独处理成文本 `=`（symbol 节点会被加反斜杠），登记在这里以便类级自检覆盖。
  mapped: [...threeCharOperators, ...Object.keys(operatorToLatex), "=="],
  refused: [...unmappableOperators, "<==="],
} as const;

class Refusal extends Error {
  readonly position: number;

  constructor(reason: string, position: number) {
    super(reason);
    this.position = position;
  }
}

/** Typst 符号名 → LaTeX 命令（同义写法取声明表里先出现的那个作规范形）。 */
const reverseSymbols: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [latexName, typstName] of symbolTable) {
    if (!map.has(typstName)) map.set(typstName, latexName);
  }
  return map;
})();

const lossNotes: ReadonlyMap<string, string> = new Map(
  structuralSubset
    .filter((entry) => !entry.reversible && entry.loss !== null)
    .map((entry) => [entry.id, entry.loss as string]),
);

type CallName = CallNode["name"] | "mat" | "cases";
const knownCalls: ReadonlySet<string> = new Set<CallName>(["frac", "sqrt", "root", "mat", "cases", "attach"]);
const isKnownCall = (name: string): name is CallName => knownCalls.has(name);
const callArgumentStops: ReadonlySet<string> = new Set([",", ";", ")"]);

const tokenize = (source: string): { kind: string; text: string; from: number; to: number }[] => {
  const tokens: { kind: string; text: string; from: number; to: number }[] = [];
  let index = 0;
  while (index < source.length) {
    const ch = source[index];
    if (/\s/.test(ch)) {
      index += 1;
      continue;
    }
    const from = index;
    if (ch === "\"") {
      index += 1;
      let text = "";
      let closed = false;
      while (index < source.length) {
        const current = source[index];
        if (current === "\\") {
          const next = source[index + 1] ?? "";
          text += next === "\"" || next === "\\" ? next : `\\${next}`;
          index += 2;
          continue;
        }
        if (current === "\"") {
          index += 1;
          closed = true;
          break;
        }
        text += current;
        index += 1;
      }
      if (!closed) throw new Refusal("字符串未闭合", from);
      tokens.push({ kind: "string", text, from, to: index });
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      while (index < source.length && /[A-Za-z0-9.]/.test(source[index])) index += 1;
      tokens.push({ kind: "identifier", text: source.slice(from, index), from, to: index });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      while (index < source.length && /[0-9.]/.test(source[index])) index += 1;
      tokens.push({ kind: "number", text: source.slice(from, index), from, to: index });
      continue;
    }
    // 多字符运算符必须整体识别：`<=` 拆成 `<` + `=` 会产出 `x < = 0` 这种错误 LaTeX。
    // 四字符的先挡掉：`<===` 既不是标准 Typst 运算符，也没有等价 LaTeX，直接拒绝比拆错更诚实。
    if (source.slice(from, from + 4) === "<===") {
      throw new Refusal("Typst 运算符 <=== 在 LaTeX 中没有等价写法", from);
    }
    const threeCharOperator = source.slice(from, from + 3);
    if (threeCharOperators.has(threeCharOperator)) {
      index += 3;
      tokens.push({ kind: "punct", text: threeCharOperator, from, to: index });
      continue;
    }
    const twoCharOperator = source.slice(from, from + 2);
    if (multiCharOperators.has(twoCharOperator)) {
      index += 2;
      tokens.push({ kind: "punct", text: twoCharOperator, from, to: index });
      continue;
    }
    // `&` 是 cases 新写法的列分隔符（真机验证的合法 Typst 形式），必须认。
    if ("()[]{},;:|^_+-*/<>=!&'\u2212\u00d7\u00f7".includes(ch)) {
      index += 1;
      tokens.push({ kind: "punct", text: ch, from, to: index });
      continue;
    }
    throw new Refusal(`不支持的字符 ${ch}（${ch.codePointAt(0)?.toString(16)}）`, from);
  }
  return tokens;
};

class Parser {
  private index = 0;

  private readonly tokens: { kind: string; text: string; from: number; to: number }[];

  private readonly notes = new Map<string, string>();

  constructor(tokens: { kind: string; text: string; from: number; to: number }[]) {
    this.tokens = tokens;
  }

  get position(): number {
    return this.index < this.tokens.length ? this.tokens[this.index].from : 0;
  }

  parseDocument(): Node[] {
    const nodes = this.parseSequence(new Set());
    if (this.index < this.tokens.length) {
      throw new Refusal(`无法解析的剩余输入: ${this.tokens[this.index].text}`, this.position);
    }
    return nodes;
  }

  private peek(offset = 0): { kind: string; text: string; from: number; to: number } | null {
    return this.tokens[this.index + offset] ?? null;
  }

  private take(): { kind: string; text: string; from: number; to: number } {
    const token = this.tokens[this.index];
    if (token === undefined) throw new Refusal("输入意外结束", 0);
    this.index += 1;
    return token;
  }

  private expect(text: string, kind?: "punct"): void {
    const token = this.peek();
    if (token === null || token.text !== text || (kind !== undefined && token.kind !== kind)) {
      throw new Refusal(`此处应为 ${text}`, this.position);
    }
    this.index += 1;
  }

  private parseSequence(stops: ReadonlySet<string>, punctuationStopsOnly = false): Node[] {
    const nodes: Node[] = [];
    while (this.index < this.tokens.length) {
      const token = this.peek();
      if (token === null) break;
      if (stops.has(token.text) && (!punctuationStopsOnly || token.kind === "punct")) break;
      if (token.text === "^" || token.text === "_") {
        const base = nodes.pop() ?? null;
        if (base === null || base.kind === "script") throw new Refusal("上下标缺少基底", token.from);
        nodes.push(this.parseScriptTail(base));
        continue;
      }
      nodes.push(this.parseAtom());
    }
    return nodes;
  }

  private parseScriptTail(base: Node): Node {
    let sup: Node[] | null = null;
    let sub: Node[] | null = null;
    while (this.index < this.tokens.length) {
      const token = this.peek();
      if (token === null || (token.text !== "^" && token.text !== "_")) break;
      this.index += 1;
      const operand = this.parseScriptOperand();
      if (token.text === "^") {
        if (sup !== null) throw new Refusal("重复的上标", token.from);
        sup = operand;
      } else {
        if (sub !== null) throw new Refusal("重复的下标", token.from);
        sub = operand;
      }
    }
    return { kind: "script", base, sup, sub };
  }

  /** 上下标的操作数：单个原子，或括号分组（分组用 ^{...} 表达）。 */
  private parseScriptOperand(): Node[] {
    const token = this.peek();
    if (token === null) throw new Refusal("上下标缺少内容", 0);
    if (token.text === "(") {
      this.index += 1;
      const inner = this.parseSequence(new Set([")"]));
      this.expect(")");
      return inner;
    }
    return [this.parseAtom()];
  }

  /** 引号内的定界符是正文，只有标点 token 能闭合分组。 */
  private parseDelimitedBody(close: string): Node[] {
    const body = this.parseSequence(new Set([close]), true);
    this.expect(close, "punct");
    return body;
  }

  private parseAtom(): Node {
    const token = this.take();
    if (token.kind === "string") return { kind: "quoted", text: token.text };
    if (token.kind === "number") return { kind: "text", text: token.text };
    if (token.kind === "identifier") {
      const name = token.text;
      const next = this.peek();
      if (next?.kind === "punct" && next.text === "(") {
        if (!isKnownCall(name)) {
          throw new Refusal(`不支持的 Typst 函数 ${name}（不在声明的子集内）`, token.from);
        }
        return this.parseCall(name, token.from);
      }
      const latex = reverseSymbols.get(name);
      if (latex !== undefined) return { kind: "symbol", latex };
      if (/^[a-zA-Z]$/.test(name)) {
        // 单字母变量在 Typst 与 LaTeX 里写法相同。
        return { kind: "text", text: name };
      }
      throw new Refusal(`不支持的 Typst 标识符 ${name}（不在声明的子集内）`, token.from);
    }
    // 定界符
    if (token.text === "(" || token.text === "[" || token.text === "{") {
      const close = token.text === "(" ? ")" : token.text === "[" ? "]" : "}";
      const body = this.parseDelimitedBody(close);
      const id = token.text === "(" ? "left-right-paren" : token.text === "[" ? "left-right-bracket" : "left-right-brace";
      const loss = lossNotes.get(id);
      if (loss !== undefined) this.notes.set(id, loss);
      return { kind: "delim", id, left: token.text, right: close, body };
    }
    if (token.text === "|") {
      const body = this.parseDelimitedBody("|");
      const loss = lossNotes.get("left-right-bar");
      if (loss !== undefined) this.notes.set("left-right-bar", loss);
      return { kind: "delim", id: "left-right-bar", left: "|", right: "|", body };
    }
    if (unmappableOperators.has(token.text)) {
      throw new Refusal(`Typst 运算符 ${token.text} 在 LaTeX 中没有等价写法`, token.from);
    }
    if (token.text === "==") {
      // 等号在 LaTeX 里就是 `=`；走 symbol 节点会被加上反斜杠（`\=`），所以用文本节点。
      return { kind: "text", text: "=" };
    }
    const mapped = operatorToLatex[token.text];
    if (mapped !== undefined) {
      return { kind: "symbol", latex: mapped };
    }
    if (token.text === ")") throw new Refusal("多余的右括号", token.from);
    if (token.text === "]") throw new Refusal("多余的右方括号", token.from);
    if (token.text === "}") throw new Refusal("多余的右花括号", token.from);
    return { kind: "text", text: token.text };
  }

  private parseCall(name: CallName, from: number): Node {
    // 调用方已确认下一个 token 是 "("；这里消费掉它，后续只看参数列表。
    this.expect("(", "punct");
    if (name === "mat" || name === "cases") {
      // 只有 mat 支持前置 `delim: "["`；在递归解析行之前确定本调用的环境。
      let environment = name === "mat" ? "pmatrix" : "cases";
      const head = this.peek();
      const colon = this.peek(1);
      if (head?.kind === "identifier" && head.text === "delim" && colon?.kind === "punct" && colon.text === ":") {
        if (name !== "mat") throw new Refusal(`${name} 不支持具名参数 delim:`, head.from);
        this.index += 2;
        const value = this.take();
        if (value.kind !== "string") throw new Refusal("delim 需要一个字符串参数", value.from);
        if (value.text !== "[") throw new Refusal(`不支持的 mat 定界符 ${value.text}（子集只含 [）`, from);
        this.expect(",", "punct");
        environment = "bmatrix";
      }
      const rows = name === "cases" ? this.parseCasesRows() : this.parseRows();
      return { kind: "env", name: environment, rows };
    }
    return this.parseFixedCall(name);
  }

  /** 固定形状在解析阶段校验，生成器只接收完整的操作数。 */
  private parseFixedCall(name: CallNode["name"]): CallNode {
    const first = this.parsePositionalArgument(name, 1);
    if (name === "sqrt") {
      this.expectFixedCallEnd(name, 1);
      return { kind: "call", name, args: [first] };
    }

    const separator = this.fixedCallDelimiter(name);
    if (separator.text !== ",") {
      const expected = name === "attach" ? "具名参数 t: 或 b:" : "第 2 个位置参数";
      throw new Refusal(`${name} 缺少${expected}`, separator.from);
    }
    this.index += 1;

    if (name === "attach") {
      const label = this.peekArgumentLabel();
      const direction = label?.text;
      if (direction !== "t" && direction !== "b") {
        const received = label === null ? "" : `，收到 ${label.text}:`;
        const position = this.peek()?.from ?? separator.to;
        throw new Refusal(`attach 的第 2 个参数必须是具名参数 t: 或 b:${received}`, position);
      }
      this.index += 2;
      const mark = this.parseNonemptyOperand(name, `具名参数 ${direction}:`);
      this.expectFixedCallEnd(name, 2);
      return { kind: "call", name, args: [first, mark], direction };
    }

    const second = this.parsePositionalArgument(name, 2);
    this.expectFixedCallEnd(name, 2);
    return { kind: "call", name, args: [first, second] };
  }

  /** 引号内的冒号或标签文本不是具名参数。 */
  private peekArgumentLabel(offset = 0) {
    const head = this.peek(offset);
    const colon = this.peek(offset + 1);
    return head?.kind === "identifier" && colon?.kind === "punct" && colon.text === ":" ? head : null;
  }

  private parsePositionalArgument(name: CallNode["name"], index: number): Operand {
    const label = this.peekArgumentLabel();
    if (label !== null) throw new Refusal(`${name} 的第 ${index} 个参数不支持具名参数 ${label.text}:`, label.from);
    return this.parseNonemptyOperand(name, `第 ${index} 个位置参数`);
  }

  private parseNonemptyOperand(name: CallNode["name"], label: string): Operand {
    const start = this.peek();
    if (start === null) {
      throw new Refusal(`${name} 参数列表未闭合，缺少${label}`, this.tokens.at(-1)?.to ?? 0);
    }
    const [first, ...rest] = this.parseSequence(callArgumentStops, true);
    if (first === undefined) throw new Refusal(`${name} 的${label}必须非空`, start.from);
    return [first, ...rest];
  }

  private fixedCallDelimiter(name: CallNode["name"]) {
    const token = this.peek();
    if (token === null) throw new Refusal(`${name} 参数列表未闭合`, this.tokens.at(-1)?.to ?? 0);
    if (token.text === ";") throw new Refusal(`${name} 不支持分隔符 ;`, token.from);
    return token;
  }

  private expectFixedCallEnd(name: CallNode["name"], arity: number): void {
    const token = this.fixedCallDelimiter(name);
    if (token.text === ",") {
      const label = this.peekArgumentLabel(1);
      const extra = this.peek(1);
      const detail = label === null ? "" : `，不支持额外具名参数 ${label.text}:`;
      const position = extra === null || (extra.kind === "punct" && extra.text === ")") ? token.from : extra.from;
      throw new Refusal(`${name} 只接受 ${arity} 个参数${detail}`, position);
    }
    this.expect(")", "punct");
  }

  /**
   * 规范形用 `,` 分行（包括单列），用 `&` 分列。
   * 只有显式的顶层 `;` 才选择旧写法：`;` 分行、`,` 分列。
   */
  private parseCasesRows(): Node[][][] {
    const start = this.position;
    const rows: Node[][][] = [];
    let cells: Node[][] = [];
    const first = this.peek();
    if (first?.kind === "punct" && first.text === ")") {
      this.index += 1;
      return rows;
    }
    const legacy = this.hasLegacyCasesSeparator();
    const cellSeparator = legacy ? "," : "&";
    const rowSeparator = legacy ? ";" : ",";
    const stops = new Set([cellSeparator, rowSeparator, ")"]);
    while (true) {
      cells.push(this.parseSequence(stops, true));
      const token = this.peek();
      if (token === null) throw new Refusal("cases 参数未闭合", start);
      if (token.text === cellSeparator) {
        this.index += 1;
        continue;
      }
      if (token.text === rowSeparator) {
        this.index += 1;
        rows.push(cells);
        cells = [];
        continue;
      }
      this.expect(")");
      rows.push(cells);
      return rows;
    }
  }

  /** 仅查看当前调用顶层的标点，不把字符串或内层分隔符当作模式信号。 */
  private hasLegacyCasesSeparator(): boolean {
    const closers: string[] = [];
    let separator: ";" | "&" | undefined;
    for (let index = this.index; index < this.tokens.length; index += 1) {
      const { kind, text, from } = this.tokens[index];
      if (kind !== "punct") continue;
      if (text === closers[closers.length - 1]) {
        closers.pop();
      } else if (text === "(" || text === "[" || text === "{" || text === "|") {
        closers.push(text === "(" ? ")" : text === "[" ? "]" : text === "{" ? "}" : "|");
      } else if (text === ")" && closers.length === 0) {
        return separator === ";";
      } else if (text === ")" || text === "]" || text === "}") {
        throw new Refusal("cases 定界符不匹配", from);
      } else if (closers.length === 0 && (text === ";" || text === "&")) {
        if (separator !== undefined && separator !== text) {
          throw new Refusal("cases 不支持混用顶层的 ; 和 & 分隔符", from);
        }
        separator = text;
      }
    }
    throw new Refusal("cases 参数未闭合", this.position);
  }

  private parseRows(): Node[][][] {
    // "(" 已由 parseCall 消费。
    const rows: Node[][][] = [];
    let cells: Node[][] = [];
    if (this.peek()?.text === ")") {
      this.index += 1;
      return rows;
    }
    while (true) {
      cells.push(this.parseSequence(new Set([",", ";", ")"])));
      const token = this.peek();
      if (token === null) throw new Refusal("参数列表未闭合", 0);
      if (token.text === ",") {
        this.index += 1;
        continue;
      }
      if (token.text === ";") {
        this.index += 1;
        rows.push(cells);
        cells = [];
        continue;
      }
      this.expect(")");
      rows.push(cells);
      return rows;
    }
  }

  currentNotes(): ConversionNote[] {
    return [...this.notes.entries()].map(([id, message]) => ({ id, message }));
  }
}

const emitLatex = (nodes: readonly Node[]): string => {
  const parts: string[] = [];
  for (const node of nodes) {
    const text = emitNode(node);
    if (text.length > 0) parts.push(text);
  }
  return parts.join(" ");
};

const emitScriptOperand = (nodes: readonly Node[]): string => {
  if (nodes.length === 1 && nodes[0].kind === "text" && nodes[0].text.length === 1) return nodes[0].text;
  if (nodes.length === 1 && nodes[0].kind === "symbol") return `\\${nodes[0].latex}`;
  // 规范形：上下标花括号内不写空格（`x^{a+b}` 而不是 `x^{a + b}`），保证往返稳定。
  return `{${nodes.map((node) => emitNode(node)).join("")}}`;
};

const emitNode = (node: Node): string => {
  switch (node.kind) {
    case "text":
      return node.text;
    case "quoted":
      return `\\text{${node.text}}`;
    case "symbol":
      return `\\${node.latex}`;
    case "call": {
      const first = emitLatex(node.args[0]);
      if (node.name === "sqrt") return `\\sqrt{${first}}`;
      const second = emitLatex(node.args[1]);
      if (node.name === "attach") return `\\${node.direction === "t" ? "overset" : "underset"}{${second}}{${first}}`;
      return node.name === "frac" ? `\\frac{${first}}{${second}}` : `\\sqrt[${first}]{${second}}`;
    }
    case "script": {
      let out = emitNode(node.base);
      if (node.sub !== null) out += `_${emitScriptOperand(node.sub)}`;
      if (node.sup !== null) out += `^${emitScriptOperand(node.sup)}`;
      return out;
    }
    case "delim": {
      const open = node.left === "(" ? "(" : node.left === "[" ? "[" : node.left === "{" ? "\\{" : "|";
      const close = node.right === ")" ? ")" : node.right === "]" ? "]" : node.right === "}" ? "\\}" : "|";
      return `\\left${open} ${emitLatex(node.body)} \\right${close}`;
    }
    case "env": {
      const body = node.rows
        .map((cells) => cells.map((cell) => emitLatex(cell)).join(" & "))
        .join(" \\\\ ");
      const name = node.name;
      return `\\begin{${name}} ${body} \\end{${name}}`;
    }
    default:
      return "";
  }
};

export const convertTypstToLatex = (source: string): ConversionOutcome => {
  if (typeof source !== "string") {
    return { status: "refused", reason: "输入不是字符串", position: 0, source: "" };
  }
  if (source.trim().length === 0) {
    return { status: "refused", reason: "公式内容为空", position: 0, source };
  }
  try {
    const parser = new Parser(tokenize(source));
    const nodes = parser.parseDocument();
    return {
      status: "converted",
      source: emitLatex(nodes),
      changes: [],
      notes: parser.currentNotes(),
    };
  } catch (error) {
    if (error instanceof Refusal) {
      return { status: "refused", reason: error.message, position: error.position, source };
    }
    return {
      status: "refused",
      reason: `转换器内部错误: ${error instanceof Error ? error.message : String(error)}`,
      position: 0,
      source,
    };
  }
};
