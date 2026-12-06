import { collectFormulaCandidates, formulaIndexSelector, indexFormulaSnapshot, locateIndexedFormula, type FormulaIndex, type FormulaIndexRow, type FormulaLocator } from './index.ts';
import { loadSavedFormulaIndex } from './saved.ts';
import { equationLabelAttribute, equationOutlineSelector, equationRefAttribute, readLoadedEquationOutline, type EquationOutline } from '../equation-reference/outline.ts';
import { resolveRelatedEquations, type RelatedEquations } from '../equation-reference/related.ts';
import { searchLibrarySymbols, type SymbolLibrary } from '../symbol-library/library.ts';
import { createFormulaReadPanel } from '../agent-api/panel.ts';
import { matchFormulaDiagnostics, type ObservedFormulaDiagnostic } from '../agent-api/diagnostics.ts';

const maxVisibleRows = 60;

/** Settle the UI wait on abort even if the reader does not cooperate. */
function readWithAbort<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T> {
  let stop: (() => void) | undefined;
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted();
    stop = () => reject(signal.reason);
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
  closed: () => void;
}>, readSaved:typeof loadSavedFormulaIndex=loadSavedFormulaIndex): () => void {
  const {document, root, documentId, current, admit, closed} = options;
  const dialog = document.createElement('dialog');
  dialog.setAttribute('data-typst-formula-index', '1');
  dialog.setAttribute('aria-label', '已加载公式索引 · Loaded formula index');
  dialog.className = 'b3-dialog__content';
  const heading = document.createElement('h2');
  heading.textContent = '已加载公式索引 · Loaded formula index';
  const limits = document.createElement('p');
  const loadedHint = '只检索当前视图已加载的公式。可另外重建本文件的已保存快照，不读取其他文档。';
  const savedHint = '正在查看本文件的已保存快照。若已编辑，请先保存后重建；仅当位置和源码与当前视图一致时才可跳转。';
  limits.textContent = loadedHint;
  const savedButton = document.createElement('button');
  savedButton.type = 'button';
  savedButton.className = 'b3-button b3-button--outline';
  savedButton.textContent = '重建已保存公式 · Rebuild saved formulas';
  savedButton.setAttribute('data-index-saved','1');
  const liveButton = document.createElement('button');
  liveButton.type = 'button';
  liveButton.className = 'b3-button b3-button--outline';
  liveButton.textContent = '查看已加载公式 · View loaded formulas';
  liveButton.setAttribute('data-index-live','1');
  liveButton.hidden = true;
  const readStatus = document.createElement('p');
  readStatus.setAttribute('role','status');
  readStatus.setAttribute('data-index-read','1');
  const query = document.createElement('input');
  query.type = 'search';
  query.className = 'b3-text-field';
  query.setAttribute('aria-label', '搜索公式源码或块 ID · Search formula source or block ID');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const results = document.createElement('ol');
  results.setAttribute('data-index-results', '1');
  results.style.maxHeight = '50vh';
  results.style.overflow = 'auto';
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'b3-button';
  closeButton.textContent = '关闭 · Close';
  const equations = document.createElement('details');
  equations.setAttribute('data-index-equations','1');
  const equationTitle = document.createElement('summary');
  const loadedTitle = '公式编号与反链（已加载视图预览） · Equation labels and backlinks';
  const savedTitle = '公式编号与反链（单文档已保存快照） · Saved document equations';
  equationTitle.textContent = loadedTitle;
  const equationResults = document.createElement('ul');
  equationResults.setAttribute('data-equation-results','1');
  const resolveButton = document.createElement('button');
  resolveButton.type = 'button';
  resolveButton.className = 'b3-button b3-button--outline';
  resolveButton.textContent = '核对已保存的跨文档引用 · Check saved cross-document references';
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
  symbolTitle.textContent = '当前作用域的宏与概念 · Scoped symbols and concepts';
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
  const close = () => {
    if (finished) return;
    finished = true;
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
      status.textContent = '公式已变动或定位有歧义；未跳转。请重新选择。';
      schedule();
      return;
    }
    close();
    resolution.node.scrollIntoView({block:'center',inline:'nearest'});
  }
  function renderEquations(text:string) {
    if (!equations.open) return;
    equationResults.replaceChildren();
    const outline = saved?.outline ?? readLoadedEquationOutline(root,admit,documentId);
    const add = (value:string) => {
      const item = document.createElement('li');
      item.textContent = value;
      equationResults.append(item);
    };
    if (outline.ok === false) { add('当前视图的章节或块身份无法验证；未展示编号。'); return; }
    const matches = (label:string,id:string) => !text || label.toLowerCase().includes(text) || id.includes(text);
    const display: string[] = [];
    for (const equation of outline.targets) {
      if (!matches(equation.label,equation.blockId)) continue;
      const backlinks = outline.backlinks.get(equation.blockId) ?? [];
      display.push(`(${equation.number}) ${equation.label} · ${equation.blockId} · ${equation.state==='conflict' ? '标签重复，无法引用' : `反链 ${backlinks.length}`}`);
      for (const link of related?.incoming.get(equation.blockId) ?? []) {
        display.push(`${link.documentId} / ${link.source.blockId} → ${equation.label} · (${equation.number}) ${equation.blockId}`);
      }
    }
    for (const ref of outline.references) if (matches(ref.label,ref.blockId)) {
      if (ref.targetDocumentId) {
        const result = related?.outgoing.get(ref.blockId);
        const detail = result?.state==='resolved' ? `(${result.target.number}) ${result.target.blockId}` : result?.state==='conflict' ? '目标标签重复，未解析' :
          result?.state==='missing' ? '已读目标文档，未找到标签' : result?.state==='unavailable' ? '目标文档无法读取或校验' : '尚未核对目标文档';
        display.push(`${ref.blockId} → ${ref.label} · ${ref.targetDocumentId} · ${detail}`);
      } else display.push(`${ref.blockId} → ${ref.label} · ${ref.target ? `(${ref.target.number}) ${ref.target.blockId}` : ref.resolution==='conflict' ? '标签重复，未解析' : '在当前视图未找到'}`);
    }
    for (const invalid of outline.invalid) if (matches(invalid.label,invalid.blockId)) display.push(`${invalid.blockId} · 无效公式标签：${invalid.label.slice(0,80)}`);
    for (const value of display.slice(0,maxVisibleRows)) add(value);
    if (display.length===0) add('当前视图没有匹配的公式标签或编号引用。');
    if (display.length>maxVisibleRows) add(`仅显示前 ${maxVisibleRows} 条，请缩小关键词。`);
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
    if (library.overflow) { add('宏库超过当前视图预算，未显示部分结果。'); return; }
    const rows = searchLibrarySymbols(library,text,maxVisibleRows+1);
    if (!library.notebookKnown) add('尚未确认当前笔记本，未纳入笔记本专属宏。');
    if (library.invalidMetadata>0) add(`${library.invalidMetadata} 条概念说明无效或重复；不影响宏定义。`);
    for (const row of rows.slice(0,maxVisibleRows)) {
      const item=add(`${row.name} = ${row.definition.slice(0,400)} · ${row.scope}${row.shadowed.length ? `（覆盖 ${row.shadowed.join('、')}）` : ''}${row.concept ? ` · ${row.concept.meaning}` : ''}`);
      const blockId = row.concept?.blockId;
      if (blockId && options.openConcept) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'b3-button b3-button--outline';
        button.textContent = `打开概念块 · ${blockId}`;
        button.addEventListener('click',()=>{
          if (!current()) { close(); return; }
          const fresh = options.library?.().rows.find(value=>value.name===row.name);
          if (fresh?.scope!==row.scope || fresh.definition!==row.definition || fresh.concept?.blockId!==blockId) { render(); return; }
          if (options.openConcept?.(blockId)) close();
          else readStatus.textContent = '宿主无法打开这个概念块。';
        });
        item.append(button);
      }
    }
    if (rows.length===0) add('当前作用域没有匹配的宏或概念。');
    if (rows.length>maxVisibleRows) add(`仅显示前 ${maxVisibleRows} 条，请缩小关键词。`);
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
      status.textContent = shown.reason === 'over-budget' ? '公式超过索引预算。' : '当前来源有缺失或无法验证的公式位置。';
      return;
    }
    const matching = shown.rows.filter(({locator}) => !text || locator.source.toLowerCase().includes(text) || locator.blockId.includes(text));
    status.textContent = `匹配 ${matching.length} / ${shown.rows.length}${matching.length > maxVisibleRows ? `，仅显示前 ${maxVisibleRows} 条，请缩小关键词。` : ''}`;
    for (const row of matching.slice(0, maxVisibleRows)) {
      const item = document.createElement('li');
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'b3-button b3-button--outline';
      const {locator,ambiguous} = row;
      const live = row.node === null ? locateIndexedFormula(snapshot,locator) : null;
      const unavailable = live?.ok === false;
      choose.textContent = `${locator.kind === 'inline' ? '行内' : '块级'} · ${locator.blockId} · ${locator.source.slice(0,240)}${ambiguous || (live?.ok === false && live.reason === 'ambiguous') ? '（定位有歧义）' : unavailable ? '（未加载或源码已变动）' : ''}`;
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
    readStatus.textContent = includeRelated ? '正在读取本文件及显式引用的目标文档…' : '正在重建已保存快照…';
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]);
    const read = async () => {
      const next = await readSaved(document,documentId,signal);
      signal.throwIfAborted();
      if (!current()) throw new Error('Formula index view changed');
      const cross = includeRelated && next.ok && next.outline.ok ? await resolveRelatedEquations(documentId,next.outline,async (id,check)=>{
        if (!current()) return null;
        const remote = await readSaved(document,id,check);
        return remote.ok ? remote.outline : null;
      },signal) : null;
      signal.throwIfAborted();
      return {next,cross};
    };
    void readWithAbort(signal,read).then(({next,cross}) => {
      if (finished || pending !== controller) return;
      if (!current()) { close(); return; }
      signal.throwIfAborted();
      if (next.ok === false) {
        readStatus.textContent = next.reason === 'over-budget' ? '已保存内容超过索引预算；仅查看已加载公式。' : '已保存内容的位置不明确；仅查看已加载公式。';
        return;
      }
      snapshot = take();
      saved = next;
      agentPanel.refresh();
      related = cross?.ok === true ? cross : null;
      resolveButton.hidden = next.outline.ok === false || !next.outline.references.some(ref=>ref.targetDocumentId);
      relatedStatus.textContent = cross?.ok === true ? `核对 ${cross.documents} 份显式目标文档，${cross.unavailable} 份不可用。反链仅覆盖本次读取的文档。` :
        cross?.ok === false ? '目标文档超过 8 份；未读取任何目标文档。' : '';
      limits.textContent = savedHint;
      equationTitle.textContent = savedTitle;
      liveButton.hidden = false;
      readStatus.textContent = '已保存快照重建完成。';
      render();
    }).catch(() => {
      if (finished || pending !== controller) return;
      if (!current()) { close(); return; }
      readStatus.textContent = '无法读取已保存内容；仅查看已加载公式。';
    }).finally(() => {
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
    observer.observe(root, { subtree:true, childList:true, attributes:true, attributeFilter:['data-content','data-node-id','data-type','data-subtype',equationLabelAttribute,equationRefAttribute] });
    render();
    query.focus();
  } catch (error) { close(); throw error; }
  return close;
}
