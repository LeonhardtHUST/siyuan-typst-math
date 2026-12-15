import test from 'node:test';
import assert from 'node:assert/strict';
import { clearEquationLinks, refreshEquationLinks, hasInlineEquationReferences, inlineEquationSelector } from '../../src/features/equation-reference/links.ts';
import {
  equationLabelAttribute as label, equationRefAttribute as ref, equationStyleAttribute as style,
  equationOutlineSelector, readLoadedEquationOutline,
} from '../../src/features/equation-reference/outline.ts';

const id = n => '20261213010101-' + String(n).padStart(7, '0');
const marker = 'data-typst-equation-link';

function fixture() {
  const jumps = [];
  const document = { createElement: tag => element({}, tag) };
  function element(attrs, tag = 'div') {
    return {
      tag, children: [], ownerDocument: document,
      classList: { contains: value => attrs.class === value },
      getAttribute: key => attrs[key] ?? null,
      setAttribute: (key, value) => { attrs[key] = value; },
      removeAttribute: key => { delete attrs[key]; },
      get isConnected() { return this === document.body || !!this.parentElement?.isConnected; },
      append(child) { this.children.push(child); child.parentElement = this; },
      remove() { this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); this.parentElement = null; },
      closest() { return attrs.class === 'protyle-wysiwyg' ? this : this.parentElement?.closest() ?? null; },
      querySelectorAll(selector) {
        const selectors = selector === equationOutlineSelector ? [label, ref] : [selector.replace(/^a?\[|\]$/g, '')];
        const byId = /^\[data-node-id="([^"]+)"\]$/.exec(selector);
        const matches = child => selector === inlineEquationSelector ? child.tag === 'span' &&
          child.getAttribute('data-type') === 'block-ref' && child.getAttribute('data-subtype') === 's' && child.getAttribute('data-id')
          : byId ? child.getAttribute('data-node-id') === byId[1] : selectors.some(key => child.getAttribute(key) !== null);
        return this.children.flatMap(child => [
          ...(matches(child) ? [child] : []), ...child.querySelectorAll(selector),
        ]);
      },
      scrollIntoView(options) { jumps.push([this, options]); },
    };
  }
  const root = element({ class: 'protyle-wysiwyg' });
  document.body = element({});
  document.body.append(root);
  const source = element({ 'data-type': 'NodeParagraph', 'data-node-id': id(1), [ref]: 'eq:first' });
  const text = element({ contenteditable: 'true' });
  const area = element({ class: 'protyle-attr', contenteditable: 'false' });
  source.append(text);
  source.append(area);
  const target = element({ 'data-type': 'NodeMathBlock', 'data-node-id': id(2), [label]: 'eq:first' });
  root.append(source);
  root.append(target);
  const admit = node => !node.excluded;
  function refresh() { refreshEquationLinks(root, readLoadedEquationOutline(root, admit, id(9)), admit, id(9)); }
  return { root, source, target, area, text, refresh, jumps, element };
}

test('reference anchor is keyboard accessible, outside text and jumps by block ID in the current editor', () => {
  const { area, target, source, refresh, text, jumps } = fixture();
  source.setAttribute(ref, id(9) + '#eq:first');
  refresh();
  const [link] = area.children;
  assert.equal(link.tag, 'a');
  assert.equal(link.getAttribute('href'), 'siyuan://blocks/' + id(2));
  assert.equal(link.getAttribute('aria-label'), '式 (1) eq:first');
  assert.equal(link.getAttribute(marker), '(1)');
  assert.equal(text.children.length, 0);
  const event = new Event('click', { cancelable: true });
  link.onclick(event);
  assert.ok(event.defaultPrevented);
  assert.deepEqual(jumps, [[target, { block: 'center', inline: 'nearest' }]]);
  target.setAttribute(style, 'roman');
  link.onclick(event);
  assert.equal(jumps.length, 1, 'stale display cannot navigate after style changes');
  refresh();
  assert.equal(area.children.length, 1);
  assert.equal(area.children[0], link);
  assert.equal(link.getAttribute(marker), '(ⅰ)');
  source.setAttribute('custom-typst-reference-template','参见式 [{value}]');
  refresh();
  assert.equal(link.getAttribute("data-typst-reference-text"),"参见式 [ⅰ]");
  link.onclick(event);
  assert.equal(jumps.length, 2);
});

test('duplicates, changed references, projected targets and detached links cannot trigger jumps', () => {
  const { area, root, source, target, refresh, jumps, element } = fixture();
  refresh();
  const stale = area.children[0].onclick;
  const duplicate = element({ 'data-type': 'NodeMathBlock', 'data-node-id': id(3), [label]: 'eq:first' });
  root.append(duplicate);
  stale(new Event('click'));
  refresh();
  assert.equal(area.children.length, 0);
  duplicate.remove();
  stale(new Event('click'));
  target.excluded = true;
  refresh();
  assert.equal(area.children.length, 0);
  target.excluded = false;
  refresh();
  source.setAttribute(ref, id(7) + '#eq:first');
  area.children[0].onclick(new Event('click'));
  refresh();
  assert.equal(area.children.length, 0);
  assert.equal(jumps.length, 0);
});

test('non-editable wrapper fallback, remounted attribute area and scoped cleanup', () => {
  const { root, source, area, refresh } = fixture();
  area.remove();
  refresh();
  assert.equal(source.querySelectorAll('[' + marker + ']').length, 1);
  source.append(area);
  refresh();
  assert.equal(source.querySelectorAll('[' + marker + ']').length, 1);
  assert.equal(area.children.length, 1);
  const nested = fixture();
  root.append(nested.root);
  nested.refresh();
  clearEquationLinks(root);
  assert.equal(area.children.length, 0);
  assert.equal(nested.area.children.length, 1);
});

test('verified remote block uses host navigation without mounting it or trusting stale links', () => {
  const { root, area, source, target, jumps } = fixture();
  const outline = readLoadedEquationOutline(root, () => true, id(9));
  target.remove();
  const opened = [];
  let current = outline;
  refreshEquationLinks(root, outline, () => true, id(9), {
    current: () => current,
    openBlock: block => { opened.push(block); return true; },
  });
  const [link] = area.children;
  const click = () => link.onclick(new Event('click'));
  click();
  assert.deepEqual(opened, [id(2)]);
  assert.equal(target.isConnected, false);
  current = null;
  click();
  current = readLoadedEquationOutline(root, () => true, id(9));
  click();
  current = outline;
  source.setAttribute(ref, 'eq:other');
  click();
  source.setAttribute(ref, 'eq:first');
  root.append(target);
  target.setAttribute(label, 'eq:renamed');
  click();
  assert.deepEqual(opened, [id(2)]);
  assert.deepEqual(jumps, []);
  target.setAttribute(label, 'eq:first');
  let highlight;
  target.animate = (_, options) => { highlight = options; };
  click();
  assert.equal(highlight.duration, 900);
  assert.equal(jumps.length, 1);
  assert.equal(opened.length, 1);
  target.getClientRects = () => [];
  click();
  assert.equal(jumps.length, 1);
  assert.deepEqual(opened, [id(2), id(2)]);
});

test('multiple opted-in native references preserve text, handlers, ordinary anchors and independent numbering', () => {
  const { root, source, target, text, element } = fixture();
  const inline = 'data-typst-inline-equation-number';
  source.removeAttribute(ref);
  const second = element({ 'data-type': 'NodeMathBlock', 'data-node-id': id(3), [label]: 'eq:next', [style]: 'roman' });
  root.append(second);
  const outline = readLoadedEquationOutline(root, () => true, id(9));
  target.remove();
  second.remove();
  function append(n, anchor='Typst', subtype='s') {
    const span = element({'data-type':'block-ref', 'data-id':id(n), 'data-subtype':subtype}, 'span');
    span.textContent = anchor;
    span.onclick = () => n;
    text.append(span);
    return span;
  }
  const ordinary = append(2, 'a normal link');
  const dynamic = append(2, 'Typst', 'd');
  const projected = append(2);
  projected.excluded = true;
  const admit = node => !node.excluded;
  assert.equal(hasInlineEquationReferences(root, admit), false);
  const a = append(2), b = append(3, "公式"), english = append(2,"Eq."), missing = append(4);
  assert.equal(hasInlineEquationReferences(root, admit), true);
  refreshEquationLinks(root, outline, admit);
  assert.equal(a.getAttribute(inline), '(1)');
  assert.equal(b.getAttribute(inline), '(ⅰ)');
  for (const span of [ordinary, dynamic, projected, missing]) assert.equal(span.getAttribute(inline), null);
  assert.equal(english.getAttribute(inline), '(1)');
  const attr = "data-typst-reference-text";
  assert.equal(a.getAttribute(attr), '式 (1)');
  assert.equal(b.getAttribute(attr), '式 (ⅰ)');
  const custom = append(2, "参见 [{value}] {label}");
  refreshEquationLinks(root, outline, admit, id(9), {referenceTemplate:"Eq. {number}"});
  assert.equal(a.getAttribute(attr), 'Eq. (1)');
  assert.equal(custom.getAttribute(attr), '参见 [1] eq:first');
  assert.equal(custom.textContent, '参见 [{value}] {label}');
  assert.equal(a.textContent, 'Typst');
  assert.equal(a.onclick(), 2);
  assert.equal(a.children.length, 0);
  a.textContent = 'changed';
  refreshEquationLinks(root, outline, admit);
  assert.equal(a.getAttribute(inline), null);
  assert.equal(a.getAttribute('data-typst-reference-text'), null);
  assert.equal(b.getAttribute(inline), '(ⅰ)');
  clearEquationLinks(root);
  assert.equal(b.getAttribute(inline), null);
  assert.equal(b.getAttribute('data-id'), id(3));
  assert.equal(b.onclick(), 3);
});

test("row labels distinguish multiple targets in one block and never guess an ambiguous number", () => {
  const {target, source, text, area, element, refresh, jumps} = fixture();
  target.setAttribute("data-content", "a /* <eq:first> */ \\ b \\ c /* <eq:last> */");
  source.setAttribute(ref, "eq:last");
  const inline = name => {
    const node = element({"data-type":"block-ref", "data-subtype":"s", "data-id":id(2)}, "span");
    node.textContent = name;
    text.append(node);
    return node;
  };
  const a = inline("eq:first"), c = inline("eq:last | See {number}"), generic = inline("式");
  refresh();
  const attr = "data-typst-reference-text";
  assert.equal(a.getAttribute(attr), "式 (1)");
  assert.equal(c.getAttribute(attr), "See (2)");
  assert.equal(generic.getAttribute(attr), null);
  const paragraphLink = area.children[0];
  assert.equal(paragraphLink.getAttribute(attr), "式 (2)");
  const last = element({});
  last.getClientRects = () => [{}];
  target.querySelector = () => ({ shadowRoot: {
    querySelector: selector => selector === '[data-typst-row-label="eq:last"]' ? last : null,
  }});
  paragraphLink.onclick(new Event("click"));
  assert.equal(jumps[0][0], last);
  target.setAttribute("data-content", "c /* <eq:last> */ \\ a /* <eq:first> */");
  paragraphLink.onclick(new Event("click"));
  assert.equal(jumps.length, 1);
  refresh();
  assert.equal(c.getAttribute(attr), "See (1)");
  assert.equal(a.getAttribute(attr), "式 (2)");
  target.setAttribute("data-content", "a /* <eq:first> */");
  refresh();
  assert.equal(c.getAttribute(attr), null);
  assert.equal(generic.getAttribute(attr), "式 (1)");
});

test('legacy anchors keep their number through repeated invalidation and paragraph replacement', async t => {
  const { createEquationSession } = await import('../../src/features/equation-reference/session.ts');
  const { root, source, target, text, element } = fixture();
  source.removeAttribute(ref);
  const saved = readLoadedEquationOutline(root, () => true, id(9));
  target.remove();
  const replace = () => {
    const span = element({'data-type':'block-ref', 'data-id':id(2), 'data-subtype':'s'}, 'span');
    span.textContent = 'Typst';
    text.append(span);
    return span;
  };
  const first = replace();
  const attr = 'data-typst-reference-text';
  const next = Promise.withResolvers();
  let reads = 0;
  const session = createEquationSession({
    document:root.ownerDocument, documentId:()=>id(9), openBlock:()=>false, admit:()=>true,
    debounceMs:0, load:async()=> reads++ ? next.promise : saved,
  });
  t.after(()=>session.dispose());
  await session.ensure(root);
  assert.equal(first.getAttribute(attr), '式 (1)');
  session.sync();
  session.sync();
  assert.equal(session.current(root), null);
  assert.equal(first.getAttribute(attr), '式 (1)');
  first.remove();
  const replacement = replace();
  session.refresh(root);
  assert.equal(replacement.getAttribute(attr), '式 (1)');
  assert.equal(replacement.textContent, 'Typst');
  replacement.setAttribute('data-id', id(3));
  session.refresh(root);
  assert.equal(replacement.getAttribute(attr), null);
  replacement.setAttribute('data-id', id(2));
  session.refresh(root);
  assert.equal(replacement.getAttribute(attr), '式 (1)');
  next.resolve(readLoadedEquationOutline(root, () => true, id(9)));
  await session.ensure(root);
  assert.equal(replacement.getAttribute(attr), null);
});
