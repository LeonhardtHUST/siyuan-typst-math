import { installCopilotChat } from "../../../src/features/copilot/chat.ts";

export async function copilotChat() {
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const expect = (ok, message) => { if (!ok) throw Error(message); };
  const preview = "[data-typst-chat-preview]";
  const toggle = "[data-typst-chat-engine]";
  const inline = "sinc(x) = frac(sin(pi x), pi x)";
  const block = 'W_T(f) = g_T(f) = 2T sinc(2T f) = 2T op("Sa")(2pi T f).';
  const formula = (tag, source) => {
    const node = document.createElement(tag);
    node.className = "language-math";
    node.dataset.content = source;
    node.dataset.mathRendered = "true";
    node.innerHTML = tag === "span" ? '<span class="katex"></span>' : '<span class="katex-display"></span>';
    return node;
  };
  const outside = formula("span", inline);
  const panel = document.createElement("div");
  panel.className = "ai-sidebar";
  const theme = document.createElement("style");
  theme.textContent = ".ai-sidebar .b3-button--text { color: rgb(50, 115, 240); }";
  panel.style.setProperty("--b3-theme-on-surface", "gray");
  panel.innerHTML = '<div class="ai-sidebar__header"><div class="ai-sidebar__actions"></div></div><div class="ai-sidebar__messages"></div>';
  const messages = panel.lastElementChild;
  panel.prepend(theme);
  const first = formula("span", inline);
  const native = first.firstChild;
  messages.append(first);
  document.body.append(outside, panel);
  let finish, pending;
  const render = async (source, display, signal) => {
    if (source === "failed") throw Error("unsupported");
    if (source === "pending") {
      pending = signal;
      await new Promise(resolve => { finish = resolve; });
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.textContent = display + source;
    return svg;
  };
  const chat = installCopilotChat(document, true, render);
  await tick();
  const button = () => panel.querySelector(toggle);
  const shows = label => {
    const el = button();
    const icon = el.querySelector("svg");
    expect(icon?.getBoundingClientRect().height === 12 &&
      getComputedStyle(icon).fill === "rgb(50, 115, 240)", "compact mark follows toolbar color");
    return el.dataset.typstChatEngine === label.toLowerCase() &&
      el.getAttribute("aria-label").startsWith(label + " / ") &&
      !el.textContent && el.querySelector('svg[aria-hidden="true"] > path')?.getAttribute("d");
  };
  const result = node => node.querySelector(preview)?.shadowRoot.textContent;
  expect(shows("Typst") && result(first) === "inline" + inline, "global Typst default");
  expect(!result(outside) && getComputedStyle(native).display === "none", "scoped replacement");
  const typstMark = shows("Typst");
  const width = button().offsetWidth;
  const color = getComputedStyle(button()).color;
  expect(getComputedStyle(button()).backgroundColor === "rgba(0, 0, 0, 0)", "neutral Typst button");
  const second = formula("div", block);
  const third = formula("span", "failed");
  messages.append(second, third);
  await tick();
  expect(result(second) === "block" + block && !result(third), "incoming message and fallback");
  button().click();
  expect(shows("KaTeX") && shows("KaTeX") !== typstMark &&
    button().offsetWidth === width && getComputedStyle(button()).color === color, "switch mark without restyling");
  expect(!result(first) && native === first.firstChild && first.dataset.content === inline &&
    getComputedStyle(native).display !== "none", "restore native");
  chat.setTypst(true);
  await tick();
  expect(shows("Typst") === typstMark && result(first) && result(second), "global mode overrides chat");
  third.dataset.content = "pending";
  await tick();
  chat.setTypst(false);
  expect(pending.aborted, "cancel stale compile");
  finish();
  await tick();
  expect(!panel.querySelector(preview) && shows("KaTeX"), "late result ignored");
  chat.dispose();
  panel.remove();
  const next = installCopilotChat(document, false, render);
  third.remove();
  document.body.append(panel);
  await tick();
  expect(shows("KaTeX") && !result(first), "late sidebar");
  button().click();
  await tick();
  button().parentElement.replaceChildren();
  await tick();
  expect(panel.querySelectorAll(toggle).length === 1 && result(first), "toolbar remount");
  next.dispose();
  expect(!button() && !result(first), "dispose");
}
