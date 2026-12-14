import { preferences } from "../usage/aliases.ts";
import { createFormulaService, schemas, type FormulaHost } from "./service.ts";

type Tool = keyof typeof schemas;
declare const __COPILOT_SKILLS__: Record<Tool, string>;
declare const siyuan: {
  plugin: { lifecycle: { onload: () => Promise<void> } };
  agent?: { registerCapability(name: string, config: object, handle: (args: Record<string, unknown>) => Promise<unknown>): Promise<unknown> };
  client: { fetch(path: string, options: object): Promise<{ status: number; text(): Promise<string> }> };
  storage: { list(dir: string): Promise<{name: string}[]>; get(path: string): Promise<{json(): Promise<{mode?: unknown; usage?: unknown}>}> };
  logger: { error(message: string): void };
};

const titles: Record<Tool, string> = {
  formula_context: "Typst Math · 查询公式和语言",
  formula_edit: "Typst Math · 编辑公式",
  formula_number: "Typst Math · 管理编号",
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
  const call = createFormulaService(host);
  for (const name of Object.keys(schemas) as Tool[]) {
    try {
      await siyuan.agent.registerCapability(name, {
        title: titles[name], description: __COPILOT_SKILLS__[name],
        inputSchema: { type: "object", ...schemas[name], additionalProperties: false },
        effects: { localRead: true, localWrite: name !== "formula_context" },
      }, args => call(name, args));
    } catch {
      siyuan.logger.error("Typst Math could not register " + name);
    }
  }
};
