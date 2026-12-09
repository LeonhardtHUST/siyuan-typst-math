/**
 * 插件 i18n 基础（用户需求 #9）。
 *
 * 规则：
 * - 用户可见文案只允许单语；禁止 `中文 · English` 拼接。
 * - 语言跟随宿主 `window.siyuan.config.lang`：`zh*` → zh_CN，其它 → en_US。
 * - 没有宿主（Node 单测/探针）时保持历史默认 zh_CN，保证测试确定性；浏览器里
 *   没有宿主配置时才退回 `navigator.language`。
 * - 缺 key 回退 en_US（再缺就回显 key），同一 key 只 warn 一次。
 * - `t()` 只做纯字符串插值；不解析 HTML，不读全局设置。
 */

import { en_US } from "./en_US.ts";
import { zh_CN } from "./zh_CN.ts";

export type Locale = "zh_CN" | "en_US";

export const locales: readonly Locale[] = ["zh_CN", "en_US"];

export type MessageParams = Readonly<Record<string, string | number>>;

const dictionaries: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  zh_CN,
  en_US,
};

let overrideLocale: Locale | null = null;
const warned = new Set<string>();

/** 测试用：固定语言；传 null 恢复按宿主/环境判断。 */
export function setLocaleForTesting(locale: Locale | null): void {
  overrideLocale = locale;
}

/** 测试用：允许缺 key 警告重新出现。 */
export function resetI18nWarningsForTesting(): void {
  warned.clear();
}

function hostLanguage(): string | null {
  try {
    const win = (globalThis as { window?: unknown }).window as
      | { siyuan?: { config?: { lang?: unknown } } }
      | undefined;
    const lang = win?.siyuan?.config?.lang;
    return typeof lang === "string" && lang.length > 0 ? lang : null;
  } catch {
    return null;
  }
}

function navigatorLanguage(): string | null {
  try {
    // Node 也实现了 navigator，但只有浏览器环境才应参与插件语言选择。
    if ((globalThis as { window?: unknown }).window === undefined) return null;
    const lang = (globalThis as { navigator?: { language?: unknown } }).navigator?.language;
    return typeof lang === "string" && lang.length > 0 ? lang : null;
  } catch {
    return null;
  }
}

function normalizeLocale(language: string | null): Locale {
  if (language === null) return "zh_CN";
  return language.toLowerCase().replace(/-/g, "_").startsWith("zh") ? "zh_CN" : "en_US";
}

export function currentLocale(): Locale {
  if (overrideLocale !== null) return overrideLocale;
  return normalizeLocale(hostLanguage() ?? navigatorLanguage());
}

function lookup(locale: Locale, key: string): string | undefined {
  return dictionaries[locale][key];
}

function interpolate(template: string, params: MessageParams | undefined): string {
  if (params === undefined) return template;
  return template.replace(/\{([A-Za-z0-9_.-]+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match);
}

/** 取一条文案；缺 key 回退 en_US，两者都没有时回显 key（并只 warn 一次）。 */
export function t(key: string, params?: MessageParams): string {
  const locale = currentLocale();
  const template = lookup(locale, key) ?? lookup("en_US", key);
  if (template === undefined) {
    if (!warned.has(key)) {
      warned.add(key);
      try {
        console.warn(`[typst] missing i18n key: ${key} (${locale})`);
      } catch {
        // 日志失败不能影响界面。
      }
    }
    return key;
  }
  return interpolate(template, params);
}

/** 字典 key 集合（完整性测试用；不暴露字典对象本身）。 */
export function messageKeys(locale: Locale): readonly string[] {
  return Object.keys(dictionaries[locale]).sort();
}

/** 是否有某条文案（调试/测试用）。 */
export function hasMessage(key: string): boolean {
  return lookup("zh_CN", key) !== undefined || lookup("en_US", key) !== undefined;
}
