// IDs are independent of editable labels. Document groups refer to the ID.
export const counters = ["none", "result", "example", "exercise", "claim", "step", "assumption"] as const;
export type TagType = {
  id: string; zh: string; en: string; short: string; note: string;
  counter: typeof counters[number];
};

export const groups = ["concepts", "results", "proof", "examples", "engineering", "custom"] as const;
type Group = typeof groups[number];
type Entry = [en:string, zh:string, note:string, hint:string, counter?:TagType["counter"], short?:string];

// Compact references retain the full name unless the writing guide specifies a short form.
const entries: Record<Exclude<Group, "custom">, Entry[]> = {
  concepts: [
    ["Axiom", "公理", "作为理论起点接受的陈述。", "State a premise accepted without proof."],
    ["Postulate", "公设", "说明理论的出发点，沿用学科惯例。", "Give a starting principle of the theory."],
    ["Assumption", "假设", "说明使用条件和有效范围。", "Specify the assumption and its scope.", "assumption", "Assump."],
    ["Hypothesis", "前提", "列出推理前提或待检验的假说。", "State a premise or hypothesis to test.", "assumption", "Hyp."],
    ["Standing Assumption", "通用假设", "写明适用于本节还是全文。", "Specify whether this holds throughout the section or document.", "assumption"],
    ["Condition", "条件", "说明结论成立的要求。", "Specify when a statement holds."],
    ["Constraint", "约束", "限定允许的取值或状态。", "Restrict the allowed values or states."],
    ["Definition", "定义", "给出概念的确切含义。", "Define a concept precisely.", "result", "Def."],
    ["Terminology", "术语", "集中说明命名和用词。", "Explain the terms in use."],
    ["Convention", "约定", "说明从多种写法中选择了哪一种。", "Specify which convention the text follows."],
    ["Notation", "记号", "为已有对象引入简写。", "Introduce a symbol for an existing object."],
    ["Setup", "问题设定", "列出讨论对象和初始条件。", "Describe the objects and initial conditions."],
    ["Preliminaries", "预备知识", "汇集后文需要的定义和假设。", "Collect the definitions and assumptions used later."],
  ],
  results: [
    ["Theorem", "定理", "陈述本节或全文的核心结果。", "State a central result.", "result", "Thm."],
    ["Proposition", "命题", "陈述可独立引用的结果。", "State a result worth citing on its own.", "result", "Prop."],
    ["Lemma", "引理", "给出后续证明要用的结果。", "Prepare a result for a later proof.", "result", "Lem."],
    ["Corollary", "推论", "指出所依据的结果和推导。", "Show how the result follows from a previous one.", "result", "Cor."],
    ["Claim", "断言", "提出证明中需要先解决的局部结论。", "State a local claim within a proof.", "claim"],
    ["Assertion", "断言", "写明所主张的结论。", "Identify the statement being asserted."],
    ["Fact", "事实", "给出已知结果的出处。", "Cite the known result."],
    ["Observation", "观察", "点出容易看出的关键一步。", "Identify the immediate inference.", "none", "Obs."],
    ["Property", "性质", "列出对象满足的特征。", "Identify a property of the object.", "result"],
    ["Criterion", "判据", "区分必要条件、充分条件和充要条件。", "Specify necessity, sufficiency or both.", "result"],
    ["Characterization", "刻画", "给出等价描述并说明两个方向。", "Establish both directions of an equivalence.", "result"],
    ["Conjecture", "猜想", "注明结论尚未证明。", "Mark a proposed result as unproved.", "none", "Conj."],
    ["Open Question", "开放问题", "说明仍待回答的问题和调查范围。", "Specify the unresolved question and scope of the search."],
    ["Open Problem", "公开未解问题", "交代检索范围和时间。", "Document where and when you checked its status."],
    ["Counterexample", "反例", "逐项核对前提，指出结论为何失效。", "Check the premises and show where the conclusion fails."],
  ],
  proof: [
    ["Proof", "证明", "给出完整论证，标明所证结论。", "Give a complete argument for the stated result."],
    ["Proof Sketch", "证明概要", "说明关键论据和略去的步骤。", "Identify the main arguments and omitted details."],
    ["Idea of the Proof", "证明思路", "交代证明的切入点。", "Explain the starting idea."],
    ["Alternative Proof", "另一证明", "给出独立的论证方法。", "Give an independent argument."],
    ["Step", "步骤", "按顺序推进证明。", "Advance the proof in sequence.", "step"],
    ["Case", "情形", "按条件分类，覆盖全部可能。", "Split by conditions covering every possibility."],
    ["Subcase", "子情形", "在当前情形下继续分类。", "Subdivide the current case."],
    ["Subclaim", "子断言", "说明子结论如何支持当前断言。", "Show how this supports the current claim.", "claim"],
    ["Reduction", "归约", "说明为何解决新问题就足够。", "Explain why solving the reduced problem suffices."],
    ["Construction", "构造", "给出对象并核验所需性质。", "Construct the object and verify its properties."],
    ["Base Case", "归纳基础", "验证起始指标对应的结论。", "Verify the first index."],
    ["Induction Hypothesis", "归纳假设", "明确假设成立的指标范围。", "Specify the indices covered by the hypothesis."],
    ["Inductive Step", "归纳步骤", "从归纳假设推出下一步结论。", "Prove the next case from the hypothesis."],
    ["Derivation", "推导", "展示关系式的由来。", "Derive the relation."],
    ["Calculation", "计算", "列出具体运算。", "Give the calculation."],
    ["Verification", "验证", "核验候选结果是否符合条件。", "Check the proposed result against the conditions."],
    ["Justification", "依据说明", "解释这一步为何成立。", "Justify the step."],
    ["Estimate", "估计", "说明变量范围和常数依赖。", "Specify the range and dependence of constants."],
    ["Bound", "界", "注明上界或下界及适用条件。", "Give an upper or lower bound and its conditions."],
    ["Algorithm", "算法", "说明输入、输出、终止条件和正确性。", "State inputs, outputs, termination and correctness."],
    ["Procedure", "步骤说明", "按执行顺序列出操作。", "List the operations in order."],
  ],
  examples: [
    ["Remark", "注记", "补充结论的含义或关联。", "Add context or a connection.", "none", "Rem."],
    ["Note", "说明", "补充记法或细节。", "Clarify notation or details."],
    ["Caveat", "限制说明", "提醒适用范围。", "State a limitation."],
    ["Warning", "警示", "指出具体误用及其后果。", "Explain a misuse and its consequences."],
    ["Example", "例", "举例说明概念。", "Illustrate the concept.", "example", "Ex."],
    ["Worked Example", "详解例题", "保留完整求解过程。", "Work through the solution.", "example"],
    ["Non-example", "非例", "说明对象不满足哪一项定义。", "Identify the condition the object fails to meet."],
    ["Special Case", "特例", "选定特定参数。", "Choose particular parameters."],
    ["Limiting Case", "极限情形", "说明参数趋近时的行为。", "Describe the limiting behavior."],
    ["Degenerate Case", "退化情形", "说明结构如何简化或失效。", "Explain how the structure simplifies or fails."],
    ["Generalization", "推广", "指出放宽的假设。", "Identify the relaxed assumptions."],
    ["Extension", "扩展", "说明扩展后的定义域。", "Specify the extended domain."],
    ["Motivation", "动机", "解释为什么想到这一步。", "Explain what suggested the step."],
    ["Intuition", "直观", "给出直观理解。", "Offer an intuitive explanation."],
    ["Heuristic", "启发式论证", "解释形成猜测的过程。", "Explain how the conjecture arose."],
    ["Analogy", "类比", "说明两个对象的对应关系和差异。", "Compare the similarities and differences."],
    ["Problem", "问题", "明确求解目标。", "State the task to solve.", "none", "Prob."],
    ["Question", "疑问", "记下需要澄清之处。", "Identify what needs clarification."],
    ["Exercise", "练习", "给出读者可独立完成的任务。", "Set a task for the reader.", "exercise", "Exer."],
    ["Hint", "提示", "提示求解方向。", "Suggest a direction."],
    ["Solution", "解答", "展开求解过程。", "Show the solution steps.", "none", "Sol."],
    ["Answer", "答案", "给出最终结果。", "Give the final result."],
    ["Attempt", "尝试", "记录尝试的方法和结果。", "Record a method tried and its outcome."],
    ["Obstacle", "障碍", "说明卡在哪一步，缺少什么条件。", "Identify where the argument stalls and what is missing."],
    ["Key Idea", "关键思路", "指出突破口。", "Identify the crucial insight."],
    ["Application", "应用", "说明如何使用结果。", "Show how to use the result."],
    ["Interpretation", "诠释", "解释结果的含义。", "Explain what the result means."],
  ],
  engineering: [
    ["Model", "模型", "说明系统边界和变量。", "Describe the system boundary and variables."],
    ["Idealization", "理想化", "说明忽略了哪些效应。", "Identify neglected effects."],
    ["Governing Equation", "控制方程", "写出系统遵循的方程。", "Specify the equations governing the system."],
    ["Constitutive Relation", "本构关系", "给出材料或介质的响应规律。", "Describe the response of the material or medium."],
    ["Initial Conditions", "初始条件", "给出初始时刻及已知量。", "Specify the initial time and known quantities."],
    ["Boundary Conditions", "边界条件", "给出边界、方向和已知量。", "Specify boundaries, directions and given data."],
    ["Approximation", "近似", "标明小参数和舍弃项。", "Identify small parameters and omitted terms."],
    ["Regime of Validity", "适用范围", "给出适用的量级或经验范围。", "Give the applicable scale or empirical range."],
    ["Physical Interpretation", "物理诠释", "指出数学量对应的可观测量。", "Relate mathematical quantities to observables."],
    ["Geometric Interpretation", "几何诠释", "指出数学量对应的几何对象。", "Relate quantities to geometric objects."],
    ["Dimensional Analysis", "量纲分析", "检查各项量纲是否一致。", "Check dimensional consistency."],
    ["Consistency Check", "自洽性检验", "核对极限情形和已知结果。", "Check limiting cases against known results."],
    ["Numerical Verification", "数值核验", "说明参照值和误差来源。", "Describe reference values and numerical errors."],
    ["Experimental Validation", "实验验证", "说明测量条件和误差来源。", "Specify experimental conditions and sources of error."],
    ["Equation", "公式", "仅引用公式时，使用公式自身的编号。", "Use equation numbering for equation references.", "none", "Eq."],
    ["Identity", "恒等式", "注明恒等关系和成立范围。", "Identify the equality and its domain."],
    ["Figure", "图", "说明图中内容和读图方法。", "Describe the figure and how to read it.", "none", "Fig."],
  ],
};

const builtins = new Map<string, {item:TagType;group:Group;hint:string}>();
for (const [group, rows] of Object.entries(entries)) {
  for (const [en, zh, note, hint, counter = "none", short = en] of rows) {
    const id = en.toLowerCase().replace(/ /g, "-");
    builtins.set(id, {item:{id, zh, en, short, note, counter}, group:group as Group, hint});
  }
}

export function isBuiltin(id: string) { return builtins.has(id); }
export function tagGroup(id: string): Group { return builtins.get(id)?.group ?? "custom"; }
export function tagNote(item: TagType, english: boolean) {
  const preset = builtins.get(item.id);
  return english && preset?.item.note === item.note ? preset.hint : item.note;
}

export function defaultCatalog(): TagType[] {
  return Array.from(builtins.values(), ({item}) => ({...item}));
}

// Persist only differences so adding a tag does not copy the entire dictionary
// to the size-limited settings file. Exports always include the full list.
export function catalogDelta(items: TagType[]) {
  return items.filter(item => {
    const base = builtins.get(item.id)?.item;
    return !base || base.zh !== item.zh || base.en !== item.en || base.note !== item.note ||
      base.short !== item.short || base.counter !== item.counter;
  });
}

export const fieldLimits = {zh:80, en:120, short:120, note:500};
export const maxCatalogBytes = 512 * 1024;

export function validateCatalog(raw: unknown): TagType[] {
  if (!Array.isArray(raw) || raw.length > 512) throw Error("size");
  const types = new Map(defaultCatalog().map(item => [item.id, item]));
  const seen = new Set<string>();
  for (const row of raw) {
    if (!row || typeof row !== "object") throw Error("format");
    const {id, counter} = row;
    if (typeof id !== "string" || (!isBuiltin(id) && !/^custom-[a-z0-9-]{1,64}$/.test(id))) throw Error("id");
    if (seen.has(id)) throw Error("duplicate");
    seen.add(id);
    if (!counters.includes(counter)) throw Error("counter");
    const field = (key: keyof typeof fieldLimits) => {
      const value = row[key];
      if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value) ||
          value.length > fieldLimits[key] || (key !== "note" && !value.trim())) throw Error(key);
      return value.trim();
    };
    types.set(id, {id, zh:field("zh"), en:field("en"), short:field("short"), note:field("note"), counter});
  }
  if (types.size > 512) throw Error("size");
  const names = new Set<string>();
  for (const {en} of types.values()) {
    const name = en.normalize("NFKC").toLowerCase();
    if (names.has(name)) throw Error("duplicate");
    names.add(name);
  }
  return [...types.values()];
}

export function readCatalog(raw: unknown) {
  try { return validateCatalog(raw); }
  catch { return defaultCatalog(); }
}

export function exportCatalog(items: TagType[]) {
  return JSON.stringify({format:"typst-structure-tags", version:1, items:validateCatalog(items)}, null, 2);
}

export function importCatalog(text: string) {
  if (new Blob([text]).size > maxCatalogBytes) throw Error("size");
  const data = JSON.parse(text.replace(/^\uFEFF/, ""));
  if (data?.format !== "typst-structure-tags" || data.version !== 1) throw Error("format");
  return validateCatalog(data.items);
}
