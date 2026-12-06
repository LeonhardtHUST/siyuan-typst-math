import type { CompileOutcome } from '../../renderer/compile-outcome.ts';
import { locateIndexedFormula, type FormulaIndex, type FormulaLocator } from '../formula-index/index.ts';

export type ObservedFormulaDiagnostic = Readonly<{
  status:'observed-compile-error';
  origin:'matching-loaded-formula';
  errorCount:number;
  /** Relative to the formula content, not the Typst template or any file. */
  userRanges:readonly string[];
}>;
export type FormulaDiagnostic = Readonly<{status:'not-captured'}> | ObservedFormulaDiagnostic;

export function summarizeFormulaCompileError(outcome:CompileOutcome):ObservedFormulaDiagnostic|undefined {
  if(outcome.status!=='compile-error'||!Number.isSafeInteger(outcome.errorCount)||outcome.errorCount<1)return;
  const result=new Set<string>();
  for(const item of outcome.diagnostics){
    if(item.severity==='error'&&item.origin==='user'&&typeof item.userRange==='string'&&
      /^\d{1,8}:\d{1,8}(?:-\d{1,8}:\d{1,8})?$/.test(item.userRange)) result.add(item.userRange);
    if(result.size===8)break;
  }
  return Object.freeze({status:'observed-compile-error',origin:'matching-loaded-formula',errorCount:outcome.errorCount,userRanges:Object.freeze([...result])});
}

/** A saved formula may use an observation only after exact locator and source matching against the loaded view. */
export function matchFormulaDiagnostics<T>(saved:Extract<FormulaIndex<null>,{ok:true}>, live:FormulaIndex<T>,
    observed:(node:T,locator:FormulaLocator)=>ObservedFormulaDiagnostic|undefined):ReadonlyMap<FormulaLocator,ObservedFormulaDiagnostic> {
  const matches=new Map<FormulaLocator,ObservedFormulaDiagnostic>();
  for(const row of saved.rows){
    if(row.ambiguous)continue;
    const located=locateIndexedFormula(live,row.locator);
    if(located.ok===true){const item=observed(located.node,row.locator);if(item)matches.set(row.locator,item);}
  }
  return matches;
}
