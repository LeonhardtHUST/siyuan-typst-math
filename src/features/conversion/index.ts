/**
 * E3-02 转换工具的统一入口。
 *
 * 两个方向共用同一份声明子集（subset.ts）：只转换子集内的构造，子集外一律
 * `status: "refused"` 并原样返回输入，供调用方"失败留原文"。
 */
export { convertLatexToTypst } from "./latex-to-typst.ts";
export type { ConversionChange, ConversionNote, ConversionOutcome } from "./latex-to-typst.ts";
export { convertTypstToLatex } from "./typst-to-latex.ts";
export {
  describeSubset,
  excludedLatex,
  structuralSubset,
  supportedDelimiters,
  supportedEnvironments,
  symbolTable,
} from "./subset.ts";
export type { SubsetEntry } from "./subset.ts";
export { describeFailure, describeRun, runConversion } from "./operation.ts";
export type { ConversionRunOptions, ConversionRunResult } from "./operation.ts";
export {
  applyConversionPlan,
  buildConversionPlan,
  defaultAcceptance,
  describePlan,
} from "./plan.ts";
export type {
  ApplyResult,
  ConversionPlan,
  ConversionRequest,
  PlanItem,
  PlanItemStatus,
} from "./plan.ts";
export {
  HostKernelError,
  buildMathBlockMarkdown,
  createHostWritebackDeps,
  extractMathBlockContent,
} from "./host-writeback.ts";
export type { HostWritebackDeps, KernelPost } from "./host-writeback.ts";
export { writeConversion, writeConversionBatch } from "./writeback.ts";
export type {
  BatchWritebackResult,
  WritebackDeps,
  WritebackItem,
  WritebackResult,
} from "./writeback.ts";

import { convertLatexToTypst } from "./latex-to-typst.ts";
import type { ConversionOutcome } from "./latex-to-typst.ts";
import { convertTypstToLatex } from "./typst-to-latex.ts";

import type { ConversionDirection as PlanDirection } from "./plan.ts";

export type ConversionDirection = PlanDirection;

/** 按方向分派；两个方向的返回结构一致，便于 UI 统一处理"成功/拒绝"。 */
export const convertMathSource = (
  source: string,
  direction: ConversionDirection,
): ConversionOutcome =>
  direction === "latex-to-typst" ? convertLatexToTypst(source) : convertTypstToLatex(source);
