// Count Unicode code points, keeping UTF-16 offsets for textarea selections.
export function installEditorStatus(box: HTMLTextAreaElement, container: Element, zh: boolean, signal: AbortSignal) {
  const doc = box.ownerDocument;
  const bar = doc.createElement("div");
  bar.className = "typst-editor-status";
  const position = doc.createElement("span");
  const totals = doc.createElement("span");
  bar.append(position, totals);
  container.append(bar);
  signal.addEventListener("abort", () => bar.remove(), {once:true});

  let source: string | undefined;
  let lineStarts: number[] = [];
  let last = -1;
  function update() {
    const value = box.value;
    if (source !== value) {
      source = value;
      last = -1;
      lineStarts = [0];
      let characters = 0;
      for (let i = 0; i < value.length; i++, characters++) {
        if (value[i] === "\n") lineStarts.push(i + 1);
        if (value.codePointAt(i)! > 0xffff) i++;
      }
      const lines = lineStarts.length;
      totals.textContent = zh ? lines + " 行  " + characters + " 字符"
        : lines + (lines === 1 ? " line  " : " lines  ") + characters + (characters === 1 ? " character" : " characters");
    }
    const caret = box.selectionDirection === "backward" ? box.selectionStart : box.selectionEnd;
    if (last === caret) return;
    last = caret;
    let line = 0, high = lineStarts.length;
    while (line + 1 < high) {
      const mid = (line + high) >>> 1;
      if (lineStarts[mid] <= caret) line = mid;
      else high = mid;
    }
    const column = Array.from(value.slice(lineStarts[line], caret)).length + 1;
    position.textContent = "L" + (line + 1) + ", C" + column;
  }
  for (const type of ["input", "selectionchange", "select", "keyup", "click"]) {
    box.addEventListener(type, update, {signal});
  }
  update();
  return {bar, update};
}
