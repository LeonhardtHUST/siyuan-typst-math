import { buildConversionPlan, type ConversionDirection, type PlanItem } from "./plan.ts";

/** A preview never returns a writer, and a refused row retains the exact source. */
export function previewFormulaConversion(id: string, source: string, direction: ConversionDirection): PlanItem {
  const refused = (reason: string): PlanItem => ({id,source,target:source,status:"refused",reason,changes:[],notes:[],subsetIds:[]});
  if (source.length > 24_576) return refused("公式超过预览上限 · Formula exceeds preview budget");
  const text=source.trim();
  if (text.startsWith("\\traw{")) return refused("原样 Typst 代码不属于数学转换子集 · Raw Typst is not a math conversion input");
  const wrapped=text.startsWith("\\t{");
  if (wrapped && !text.endsWith("}")) return refused("Typst 包装未闭合 · Unclosed Typst wrapper");
  if (wrapped && direction === "latex-to-typst") return refused("已明确标记为 Typst · Input is explicitly marked Typst");
  // User explicitly chooses the direction for unwrapped input. Rendering mode is
  // not proof of syntax or intent; do not treat it as a reliable classifier.
  const input = wrapped ? text.slice(3,-1) : source;
  let item: PlanItem;
  try { item=buildConversionPlan([{id,source:input}],direction).items[0]; }
  catch { return refused("无法安全解析公式 · Formula could not be safely parsed"); }
  if (item.status === "refused") return {...item,source,target:source};
  if (input.trim() === "") return refused("没有公式内容 · Empty math source");
  const target=direction === "latex-to-typst" ? `\\t{${item.target.trim()}}` : item.target.trim();
  return {...item,source,target:target===text?source:target,status:target===text?"unchanged":"converted"};
}
