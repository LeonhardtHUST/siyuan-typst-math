(() => {
  const out = { blocks: [], inline: [], containers: document.querySelectorAll('[data-typst-preview]').length, stylePresent: !!document.getElementById("siyuan-typst-plugin-next-style") };
  for (const n of Array.from(document.querySelectorAll('[data-type="NodeMathBlock"]'))) {
    const holder = n.firstElementChild;
    const rect = holder ? holder.getBoundingClientRect() : null;
    out.blocks.push({
      content: (n.getAttribute("data-content") || "").slice(0, 20).replace(/\n/g, " "),
      hasKatex: !!n.querySelector(".katex"),
      hasKatexDisplay: !!n.querySelector(".katex-display"),
      hasMathML: !!n.querySelector("math"),
      holderClass: holder ? String(holder.className).slice(0, 24) : null,
      holderHeight: rect ? Math.round(rect.height) : null,
      innerHTMLLen: n.innerHTML.length,
      text: (n.innerText || "").replace(/\s+/g, " ").slice(0, 40),
    });
  }
  for (const s of Array.from(document.querySelectorAll('span[data-type="inline-math"]'))) {
    const rect = s.getBoundingClientRect();
    out.inline.push({
      content: (s.getAttribute("data-content") || "").slice(0, 14),
      hasKatex: !!s.querySelector(".katex"),
      width: Math.round(rect.width), height: Math.round(rect.height),
      innerHTMLLen: s.innerHTML.length,
      text: (s.innerText || "").replace(/\s+/g, " ").slice(0, 30),
    });
  }
  return JSON.stringify(out);
})()
