import { collectFormulaCandidates, formulaIndexSelector, indexFormulaSnapshot, locateIndexedFormula, type FormulaIndex, type FormulaIndexRow, type FormulaLocator } from './index.ts';
import { loadSavedFormulaIndex } from './saved.ts';
import { formatEquationNumber, type EquationTarget, equationStyleAttribute, equationLabelAttribute, equationOutlineSelector, equationRefAttribute, readLoadedEquationOutline, type EquationOutline } from '../equation-reference/outline.ts';
import { resolveRelatedEquations, type RelatedEquations } from '../equation-reference/related.ts';
import { searchLibrarySymbols, type SymbolLibrary } from '../symbol-library/library.ts';
import { createFormulaReadPanel } from '../agent-api/panel.ts';
import { matchFormulaDiagnostics, type ObservedFormulaDiagnostic } from '../agent-api/diagnostics.ts';
import { t } from '../../i18n/index.ts';

import { abortReason, createAbortScope, throwIfAborted } from "../../libs/abort-compat.ts";

const maxVisibleRows = 60;

/** Settle the UI wait on abort even if the reader does not cooperate. */
function readWithAbort<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T> {
  let stop: (() => void) | undefined;
  return new Promise<T>((resolve, reject) => {
    throwIfAborted(signal);
    stop = () => reject(abortReason(signal));
    signal.addEventListener('abort', stop, {once:true});
    // Start in the click handler and keep observing late rejections.
    void read().then(resolve, reject);
  }).finally(() => {
    if (stop) signal.removeEventListener('abort', stop);
  });
}

/** Local read-only view. Saved-document reads are explicit and scoped to this document. */
export function openFormulaIndexDialog(options: Readonly<{
  document: Document;
  root: HTMLElement;
  documentId: string;
  current: () => boolean;
  admit: (node: HTMLElement) => boolean;
  library?: () => SymbolLibrary;
  observedDiagnostic?: (node:HTMLElement,locator:FormulaLocator)=>ObservedFormulaDiagnostic|undefined;
  openConcept?: (blockId:string) => boolean;
  equationView?: {
    read: () => EquationOutline | null;
    subscribe: (listener: () => void) => () => void;
    openBlock: (id: string) => boolean;
  };
  closed: () => void;
}>, readSaved:typeof loadSavedFormulaIndex=loadSavedFormulaIndex): () => void {
  const {document, root, documentId, current, admit, closed} = options;
  const dialog = document.createElement('dialog');
  dialog.setAttribute('data-typst-formula-index', '1');
  dialog.setAttribute('aria-label', t('dialog.formulaIndex.title'));
  dialog.className = 'b3-dialog__content';
  const heading = document.createElement('h2');
  heading.textContent = t('dialog.formulaIndex.title');
  const limits = document.createElement('p');
  const loadedHint = t('dialog.formulaIndex.loadedHint');
  const savedHint = t('dialog.formulaIndex.savedHint');
  limits.textContent = loadedHint;
  const savedButton = document.createElement('button');
  savedButton.type = 'button';
  savedButton.className = 'b3-button b3-button--outline';
  savedButton.textContent = t('dialog.formulaIndex.rebuild');
  savedButton.setAttribute('data-index-saved','1');
  const liveButton = document.createElement('button');
  liveButton.type = 'button';
  liveButton.className = 'b3-button b3-button--outline';
  liveButton.textContent = t('dialog.formulaIndex.viewLoaded');
  liveButton.setAttribute('data-index-live','1');
  liveButton.hidden = true;
  const readStatus = document.createElement('p');
  readStatus.setAttribute('role','status');
  readStatus.setAttribute('data-index-read','1');
  const query = document.createElement('input');
  query.type = 'search';
  query.className = 'b3-text-field';
  query.setAttribute('aria-label', t('dialog.formulaIndex.searchLabel'));
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const results = document.createElement('ol');
  results.setAttribute('data-index-results', '1');
  results.style.maxHeight = '50vh';
  results.style.overflow = 'auto';
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'b3-button';
  closeButton.textContent = t('common.close');
  const equations = document.createElement('details');
  equations.setAttribute('data-index-equations','1');
  const equationTitle = document.createElement('summary');
  const loadedTitle = t(options.equationView ? 'equation.index' : 'dialog.formulaIndex.equationsTitle.loaded');
  const savedTitle = t('dialog.formulaIndex.equationsTitle.saved');
  equationTitle.textContent = loadedTitle;
  const equationResults = document.createElement('ul');
  equationResults.setAttribute('data-equation-results','1');
  const resolveButton = document.createElement('button');
  resolveButton.type = 'button';
  resolveButton.className = 'b3-button b3-button--outline';
  resolveButton.textContent = t('dialog.formulaIndex.checkReferences');
  resolveButton.setAttribute('data-index-related','1');
  resolveButton.hidden = true;
  const relatedStatus = document.createElement('p');
  relatedStatus.setAttribute('data-index-related-status','1');
  relatedStatus.setAttribute('role','status');
  equations.append(equationTitle,resolveButton,relatedStatus,equationResults);
  const symbols = document.createElement('details');
  symbols.setAttribute('data-index-symbols','1');
  symbols.hidden = !options.library;
  const symbolTitle = document.createElement('summary');
  symbolTitle.textContent = t('dialog.formulaIndex.symbolsTitle');
  const symbolResults = document.createElement('ul');
  symbolResults.setAttribute('data-symbol-results','1');
  symbols.append(symbolTitle,symbolResults);
  const agentPanel = createFormulaReadPanel(document,documentId,()=>saved,current,index=>options.observedDiagnostic
    ? matchFormulaDiagnostics(index,take(),options.observedDiagnostic) : new Map());
  dialog.append(heading, limits, savedButton, liveButton, readStatus, query, status, results, equations, symbols, agentPanel.element, closeButton);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  const take = () => indexFormulaSnapshot(documentId, collectFormulaCandidates(root,admit));
  let snapshot = take();
  let saved: { formulas:FormulaIndex<null>; outline:EquationOutline } | null = null;
  let pending: AbortController | null = null;
  let related: Extract<RelatedEquations,{ok:true}> | null = null;
  const unsubscribe = options.equationView?.subscribe(() => { if (!saved && equations.open) schedule(); });
  const close = () => {
    if (finished) return;
    finished = true;
    unsubscribe?.();
    clearTimeout(timer);
    pending?.abort();
    agentPanel.close();
    observer.disconnect();
    dialog.remove();
    closed();
  };
  function focusRow(row: FormulaIndexRow<HTMLElement | null>) {
    if (!current()) { close(); return; }
    const resolution = locateIndexedFormula(take(), row.locator);
    if (resolution.ok === false || (row.node !== null && resolution.node !== row.node)) {
      status.textContent = t('dialog.formulaIndex.stale');
      schedule();
      return;
    }
    close();
    resolution.node.scrollIntoView({block:'center',inline:'nearest'});
  }
  function renderEquations(text:string) {
    if (!equations.open) return;
    equationResults.replaceChildren();
    const outline = saved?.outline ?? (options.equationView ? options.equationView.read() : readLoadedEquationOutline(root,admit,documentId));
    const add = (value:string, target?:EquationTarget, external=false) => {
      const item = document.createElement('li');
      if (target?.state === 'unique') {
        const link = document.createElement('a');
        link.href = `siyuan://blocks/${target.blockId}`;
        link.textContent = formatEquationNumber(target.number);
        link.setAttribute("data-typst-index-number", "");
        link.onclick = event => {
          event.preventDefault();
          if (finished || !current() || !item.isConnected) return;
          if (!external) {
            if (!saved && options.equationView) {
              const now = options.equationView.read();
              if (!now?.ok || !now.targets.some(row => row.state === 'unique' && row.blockId === target.blockId &&
                  row.number === target.number && row.label === target.label)) {
                status.textContent = t('dialog.formulaIndex.stale');
                return;
              }
            }
            const live = readLoadedEquationOutline(root,admit,documentId);
            const row = live.ok ? live.targets.find(entry => entry.blockId === target.blockId && entry.label === target.label) : undefined;
            if (row?.state === 'unique' && row.label === target.label && (saved || options.equationView || row.number === target.number)) {
              const node = [...root.querySelectorAll<HTMLElement>(equationOutlineSelector)].find(node =>
                node.closest('.protyle-wysiwyg') === root && admit(node) && node.getAttribute('data-node-id') === target.blockId);
              if (node) {
                close();
                const badge = row.line === undefined ? null : node.querySelector('[data-typst-preview="block"]')
                  ?.shadowRoot?.querySelector(`[data-typst-row-label="${row.label}"]`);
                (badge ?? node).scrollIntoView({block:'center',inline:'nearest'});
                return;
              }
            }
            if ((!saved && !options.equationView) || !live.ok || row) { status.textContent = t('dialog.formulaIndex.stale'); return; }
          }
          if ((options.equationView?.openBlock ?? options.openConcept)?.(target.blockId)) close();
          else status.textContent = t('dialog.formulaIndex.stale');
        };
        const description = document.createElement('span');
        description.textContent = ' ' + value;
        item.append(link, description);
      } else item.textContent = value;
      equationResults.append(item);
    };
    if (!outline) { add(t('equation.unavailable')); return; }
    if (outline.ok === false) { add(t('dialog.formulaIndex.outlineUnverified')); return; }
    const matches = (label:string,id:string, target?:EquationTarget) => !text || label.toLowerCase().includes(text) ||
      id.includes(text) || (target && formatEquationNumber(target.number).toLowerCase().includes(text));
    const display: Parameters<typeof add>[] = [];
    for (const equation of outline.targets) {
      if (!matches(equation.label,equation.blockId,equation)) continue;
      const backlinks = outline.backlinks.get(equation.blockId)?.filter(link => link.label === equation.label) ?? [];
      const details = equation.state==='conflict' ? t('dialog.formulaIndex.conflictDuplicate') :
        t('dialog.formulaIndex.backlinks',{count:backlinks.length});
      display.push([`${equation.label} · ${equation.blockId} · ${details}`, equation]);
      for (const link of related?.incoming.get(equation.blockId) ?? []) {
        if (link.source.label !== equation.label) continue;
        display.push([`${link.documentId} / ${link.source.blockId} → ${equation.label} · ${equation.blockId}`, equation]);
      }
    }
    for (const ref of outline.references) if (matches(ref.label,ref.blockId,ref.target)) {
      if (ref.targetDocumentId) {
        const result = related?.outgoing.get(ref.blockId);
        const detail = result?.state==='resolved' ? result.target.blockId : result?.state==='conflict' ? t('dialog.formulaIndex.refConflict') :
          result?.state==='missing' ? t('dialog.formulaIndex.refMissing') : result?.state==='unavailable' ? t('dialog.formulaIndex.refUnavailable') : t('dialog.formulaIndex.refUnchecked');
        display.push([`${ref.blockId} → ${ref.label} · ${ref.targetDocumentId} · ${detail}`, result?.state==='resolved' ? result.target : undefined, true]);
      } else display.push([`${ref.blockId} → ${ref.label} · ${ref.target ? ref.target.blockId : ref.resolution==='conflict' ? t('dialog.formulaIndex.localConflict') : t('dialog.formulaIndex.localMissing')}`,ref.target]);
    }
    for (const invalid of outline.invalid) if (matches(invalid.label,invalid.blockId)) {
      const detail = t('dialog.formulaIndex.invalidLabel',{label:invalid.label.slice(0,80)});
      display.push([`${invalid.blockId} · ${detail}`]);
    }
    for (const row of display.slice(0,maxVisibleRows)) add(...row);
    if (display.length===0) add(t('dialog.formulaIndex.emptyEquations'));
    if (display.length>maxVisibleRows) add(t('dialog.formulaIndex.showingFirst',{count:maxVisibleRows}));
  }
  function renderLibrary(text:string) {
    const library = symbols.open ? options.library?.() : undefined;
    if (!library) return;
    symbolResults.replaceChildren();
    const add = (value:string) => {
      const item = document.createElement('li');
      item.textContent = value;
      symbolResults.append(item);
      return item;
    };
    if (library.overflow) { add(t('dialog.formulaIndex.libraryOverflow')); return; }
    const rows = searchLibrarySymbols(library,text,maxVisibleRows+1);
    if (!library.notebookKnown) add(t('dialog.formulaIndex.libraryNotebookUnknown'));
    if (library.invalidMetadata>0) add(t('dialog.formulaIndex.libraryInvalidMetadata',{count:library.invalidMetadata}));
    for (const row of rows.slice(0,maxVisibleRows)) {
      const item=add(`${row.name} = ${row.definition.slice(0,400)} · ${row.scope}${row.shadowed.length ? t('dialog.formulaIndex.shadowed',{names:row.shadowed.join(t('common.listSeparator'))}) : ''}${row.concept ? ` · ${row.concept.meaning}` : ''}`);
      const blockId = row.concept?.blockId;
      if (blockId && options.openConcept) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'b3-button b3-button--outline';
        button.textContent = [t('dialog.formulaIndex.openConcept'),blockId].join(' · ');
        button.addEventListener('click',()=>{
          if (!current()) { close(); return; }
          const fresh = options.library?.().rows.find(value=>value.name===row.name);
          if (fresh?.scope!==row.scope || fresh.definition!==row.definition || fresh.concept?.blockId!==blockId) { render(); return; }
          if (options.openConcept?.(blockId)) close();
          else readStatus.textContent = t('dialog.formulaIndex.openConceptFailed');
        });
        item.append(button);
      }
    }
    if (rows.length===0) add(t('dialog.formulaIndex.emptySymbols'));
    if (rows.length>maxVisibleRows) add(t('dialog.formulaIndex.showingFirst',{count:maxVisibleRows}));
  }
  function render() {
    if (finished) return;
    if (!current()) { close(); return; }
    results.replaceChildren();
    const text = query.value.trim().toLowerCase();
    renderEquations(text);
    renderLibrary(text);
    const renderedSaved = saved;
    const shown = renderedSaved?.formulas ?? snapshot;
    if (shown.ok === false) {
      status.textContent = shown.reason === 'over-budget' ? t('dialog.formulaIndex.overBudget') : t('dialog.formulaIndex.missingPositions');
      return;
    }
    const matching = shown.rows.filter(({locator}) => !text || locator.source.toLowerCase().includes(text) || locator.blockId.includes(text));
    status.textContent = t('dialog.formulaIndex.matchCount',{matched:matching.length,total:shown.rows.length})
      + (matching.length > maxVisibleRows ? t('dialog.formulaIndex.showingFirstSuffix',{count:maxVisibleRows}) : '');
    for (const row of matching.slice(0, maxVisibleRows)) {
      const item = document.createElement('li');
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'b3-button b3-button--outline';
      const {locator,ambiguous} = row;
      const live = row.node === null ? locateIndexedFormula(snapshot,locator) : null;
      const unavailable = live?.ok === false;
      choose.textContent = [locator.kind === 'inline' ? t('dialog.formulaIndex.kind.inline') : t('dialog.formulaIndex.kind.block'),
        locator.blockId,
        `${locator.source.slice(0,240)}${ambiguous || (live?.ok === false && live.reason === 'ambiguous') ? t('dialog.formulaIndex.ambiguous') : unavailable ? t('dialog.formulaIndex.unavailable') : ''}`].join(' · ');
      choose.disabled = ambiguous || unavailable;
      choose.addEventListener('click', () => { if (saved===renderedSaved) focusRow(row); });
      item.append(choose);
      results.append(item);
    }
  }
  function schedule() {
    if (finished || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!current()) { close(); return; }
      snapshot = take();
      render();
    }, 40);
  }
  const relevantSelector = `${formulaIndexSelector}, ${equationOutlineSelector}`;
  const includesFormula = (node: Node): boolean => node.nodeType === 1 &&
    ((node as Element).matches(relevantSelector) || (node as Element).querySelector(relevantSelector) !== null);
  const Observer = document.defaultView?.MutationObserver;
  if (!Observer) throw new Error('Formula index requires a live window');
  const observer = new Observer(records => {
    if (records.some(record => record.type === 'attributes' || [...record.addedNodes,...record.removedNodes].some(includesFormula))) schedule();
  });
  const clearSaved = () => {
    saved = null;
    related = null;
    agentPanel.refresh();
    resolveButton.hidden = true;
    relatedStatus.textContent = '';
    limits.textContent = loadedHint;
    equationTitle.textContent = loadedTitle;
    snapshot = take();
  };
  const rebuild = (includeRelated:boolean) => {
    if (finished || !current() || pending !== null) return;
    const controller = new AbortController();
    pending = controller;
    // Retire the old lease before the host read, including failed and cancelled reads.
    clearSaved();
    liveButton.hidden = false;
    render();
    savedButton.disabled = resolveButton.disabled = true;
    readStatus.textContent = includeRelated ? t('dialog.formulaIndex.readingWithTargets') : t('dialog.formulaIndex.rebuilding');
    const scope = createAbortScope({ parents: [controller.signal], timeoutMs: 12_000 });
    const { signal } = scope;
    const read = async () => {
      const next = await readSaved(document,documentId,signal);
      throwIfAborted(signal);
      if (!current()) throw new Error('Formula index view changed');
      const cross = includeRelated && next.ok && next.outline.ok ? await resolveRelatedEquations(documentId,next.outline,async (id,check)=>{
        if (!current()) return null;
        const remote = await readSaved(document,id,check);
        return remote.ok ? remote.outline : null;
      },signal) : null;
      throwIfAborted(signal);
      return {next,cross};
    };
    void readWithAbort(signal,read).then(({next,cross}) => {
      if (finished || pending !== controller) return;
      if (!current()) { close(); return; }
      throwIfAborted(signal);
      if (next.ok === false) {
        readStatus.textContent = next.reason === 'over-budget' ? t('dialog.formulaIndex.savedOverBudget') : t('dialog.formulaIndex.savedUnclear');
        return;
      }
      snapshot = take();
      saved = next;
      agentPanel.refresh();
      related = cross?.ok === true ? cross : null;
      resolveButton.hidden = next.outline.ok === false || !next.outline.references.some(ref=>ref.targetDocumentId);
      relatedStatus.textContent = cross?.ok === true ? t('dialog.formulaIndex.relatedSummary',{documents:cross.documents,unavailable:cross.unavailable}) :
        cross?.ok === false ? t('dialog.formulaIndex.tooManyTargets') : '';
      limits.textContent = savedHint;
      equationTitle.textContent = savedTitle;
      liveButton.hidden = false;
      readStatus.textContent = t('dialog.formulaIndex.rebuilt');
      render();
    }).catch(() => {
      if (finished || pending !== controller) return;
      if (!current()) { close(); return; }
      readStatus.textContent = t('dialog.formulaIndex.savedReadFailed');
    }).finally(() => {
      scope.dispose();
      if (pending !== controller) return;
      pending = null;
      if (!finished) {
        savedButton.disabled = resolveButton.disabled = false;
        liveButton.hidden = saved===null;
      }
    });
  };
  savedButton.addEventListener('click',()=>rebuild(false));
  resolveButton.addEventListener('click',()=>rebuild(true));
  liveButton.addEventListener('click', () => {
    pending?.abort();
    pending = null;
    savedButton.disabled = resolveButton.disabled = false;
    clearSaved();
    liveButton.hidden = true;
    readStatus.textContent = '';
    render();
  });
  query.addEventListener('input', render);
  equations.addEventListener('toggle', render);
  symbols.addEventListener('toggle', render);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  document.body.append(dialog);
  try {
    dialog.showModal();
    observer.observe(root, { subtree:true, childList:true, attributes:true, attributeFilter:['data-content','data-node-id','data-type','data-subtype',equationLabelAttribute,equationRefAttribute,equationStyleAttribute] });
    render();
    query.focus();
  } catch (error) { close(); throw error; }
  return close;
}
