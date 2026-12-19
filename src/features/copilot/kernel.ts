import { createDebugBridge } from "./debug-bridge.ts";
import { createExportBridge, type ExportRpc } from "./export-bridge.ts";
import { preferences } from "../usage/aliases.ts";
import { createFormulaService, schemas, type FormulaHost } from "./service.ts";

type Tool = keyof typeof schemas;
declare const __COPILOT_SKILLS__: Record<Tool, string>;
declare const siyuan: {
  plugin: { lifecycle: { onload: () => Promise<void> } };
  rpc?: ExportRpc;
  agent?: { registerCapability(name: string, config: object, handle: (args: Record<string, unknown>) => Promise<unknown>): Promise<unknown> };
  client: { fetch(path: string, options: object): Promise<{ status: number; text(): Promise<string> }> };
  storage: { put(path: string, text: string): Promise<void>; list(dir: string): Promise<{name: string}[]>; get(path: string): Promise<{text(): Promise<string>; json(): Promise<{mode?: unknown; usage?: unknown}>}> };
  logger: { error(message: string): void };
};

const titles: Record<Tool, string> = {
  formula_context: "查询公式和语言",
  formula_create: "新建块公式",
  formula_edit: "编辑公式",
  formula_number: "管理编号",
  formula_convert: "预览公式转换",
  formula_format: "预览代码美化",
  formula_references: "查询公式引用",
  formula_audit: "检查公式编号",
  formula_settings: "管理插件设置",
  formula_mode: "设置文档或公式语言",
  formula_export: "导出公式",
  formula_symbols: "查找数学符号",
  formula_outline: "查看文档符号",
  formula_trace: "追踪文档符号",
  formula_usage: "统计公式写法",
  formula_complete: "补全公式",
  formula_check: "检查公式语法",
  formula_debug: "调试公式",
  formula_help: "查看公式帮助",
  search_equations: "跨文档搜索公式",
  resolve_equation_reference: "解析公式引用",
  get_equation_backlinks: "查询跨文档反链",
  insert_equation_reference: "插入公式引用",
  inspect_equation_references: "检查跨文档引用",
  repair_equation_reference: "修复公式引用",
};

async function request(path: string, body: object) {
  const response = await siyuan.client.fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), timeout: 5000,
  });
  if (response.status !== 200) throw new Error("host");
  const text = await response.text();
  if (text.length > 16 * 1024 * 1024) throw new Error("over-budget");
  return JSON.parse(text);
}

const host: FormulaHost = {
  async readSettings() {
    if (!(await siyuan.storage.list(".")).some(entry => entry.name === "settings.json")) return null;
    return (await siyuan.storage.get("settings.json")).text();
  },
  modeChanged(mode) {
    // Saving is already confirmed. Offline windows will read the mode on startup.
    try { void siyuan.rpc?.broadcast("formulaGlobalMode", [mode]).catch(() => {}); }
    catch { /* Older hosts can lack broadcast. */ }
  },
  writeSettings: text => siyuan.storage.put("settings.json", text),
  async settings() {
    const exists = (await siyuan.storage.list(".")).some(entry => entry.name === "settings.json");
    const settings = exists ? await (await siyuan.storage.get("settings.json")).json() : undefined;
    return {
      globalMode: settings?.mode === "typst-first" ? "typst-first" : "katex-first",
      typstPreferences: preferences(settings?.usage),
    };
  },
  async post(path, body) {
    const result = await request(path, body);
    if (result?.code !== 0) throw new Error("host");
    return result.data;
  },
  async root(id) {
    const info = await host.post("/api/block/getBlockInfo", { id }) as {rootID: string};
    return info.rootID;
  },
  async tree(id) {
    // Only resolve the host's own canonical document path. Never accept a path from a model.
    const info = await host.post("/api/block/getBlockInfo", { id }) as { rootID: string; box: string; path: string };
    if (info.rootID !== id || !/^\d{14}-[a-z0-9]{7}$/.test(info.box) ||
        !/^(?:\/\d{14}-[a-z0-9]{7})+\.sy$/.test(info.path) || !info.path.endsWith("/" + id + ".sy")) {
      throw new Error("invalid-document");
    }
    return request("/api/file/getFile", { path: "/data/" + info.box + info.path });
  },
};

siyuan.plugin.lifecycle.onload = async () => {
  if (!siyuan.agent?.registerCapability) return;
  const bridge = createExportBridge(siyuan.rpc);
  try { await bridge.bind(); }
  catch { siyuan.logger.error("Formula export RPC is unavailable"); }
  host.exportFile = bridge.request;
  const debug = createDebugBridge(siyuan.rpc);
  try { await debug.bind(); }
  catch { siyuan.logger.error("Formula debug RPC is unavailable"); }
  host.debugFormula = debug.request;
  const call = createFormulaService(host);
  for (const name of Object.keys(schemas) as Tool[]) {
    try {
      await siyuan.agent.registerCapability(name, {
        title: titles[name], description: __COPILOT_SKILLS__[name],
        inputSchema: { type: "object", ...schemas[name], additionalProperties: false },
        effects: { localRead: true, localWrite: ["formula_create", "formula_edit", "formula_number", "formula_settings", "formula_mode", "formula_export",
          "insert_equation_reference", "repair_equation_reference"].includes(name) },
      }, args => call(name, args));
    } catch {
      siyuan.logger.error("Typst Math could not register " + name);
    }
  }
};
