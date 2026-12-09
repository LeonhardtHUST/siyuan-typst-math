import { t } from "../../i18n/index.ts";
import { buildConversionPlan, type ConversionDirection, type PlanItem } from "./plan.ts";

/** A preview never returns a writer, and a refused row retains the exact source. */
export function previewFormulaConversion(id: string, source: string, direction: ConversionDirection): PlanItem {
  const refused = (reason: string): PlanItem => ({id,source,target:source,status:"refused",reason,changes:[],notes:[],subsetIds:[]});
  if (source.length > 24_576) return refused(t("conversion.refused.previewBudget"));
  const text=source.trim();
  if (text.startsWith("\\traw{")) return refused(t("conversion.refused.rawTypst"));
  const wrapped=text.startsWith("\\t{");
  if (wrapped && !text.endsWith("}")) return refused(t("conversion.refused.unclosedWrapper"));
  if (wrapped && direction === "latex-to-typst") return refused(t("conversion.refused.explicitTypst"));
  // User explicitly chooses the direction for unwrapped input. Rendering mode is
  // not proof of syntax or intent; do not treat it as a reliable classifier.
  const input = wrapped ? text.slice(3,-1) : source;
  let item: PlanItem;
  try { item=buildConversionPlan([{id,source:input}],direction).items[0]; }
  catch { return refused(t("conversion.refused.unparsable")); }
  if (item.status === "refused") return {...item,source,target:source};
  if (input.trim() === "") return refused(t("conversion.refused.empty"));
  const target=direction === "latex-to-typst" ? `\\t{${item.target.trim()}}` : item.target.trim();
  return {...item,source,target:target===text?source:target,status:target===text?"unchanged":"converted"};
}
