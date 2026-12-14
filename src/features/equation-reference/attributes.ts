import type { KernelPostLike } from "../document-mode/host.ts";
import { defaultEquationStyle, equationStyle, equationLabelAttribute, equationRefAttribute, equationStyleAttribute, parseEquationReference, type EquationStyle } from "./outline.ts";

import { isReferenceTemplate, referenceTemplateAttribute } from "./template.ts";

type Attributes = Record<string, string | null>;

async function updateAttributes(post: KernelPostLike, id: string, before: Attributes, after: Attributes,
  current: () => boolean): Promise<void> {
  if (!/^\d{14}-[a-z0-9]{7}$/.test(id)) throw new Error("Invalid block");
  const matches = async (expected: Attributes) => {
    const { code, data } = await post("/api/attr/getBlockAttrs", { id });
    if (code !== 0 || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("Cannot read block");
    const attrs = "attrs" in data ? data.attrs : data;
    if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) throw new Error("Invalid attributes");
    return Object.entries(expected).every(([key,value]) => ((attrs as Record<string, unknown>)[key] ?? null) === value);
  };
  if (!current() || !await matches(before) || !current()) throw new Error("Block changed");
  const attrs = Object.fromEntries(Object.entries(after).filter(([key,value]) => before[key] !== value));
  if (Object.keys(attrs).length === 0) return;
  const result = await post("/api/attr/setBlockAttrs", { id, attrs });
  if (result.code !== 0 || !await matches(after)) throw new Error("Unconfirmed attributes");
}

export function saveEquationLabel(post: KernelPostLike, id: string, previous: string | null,
  label: string | null, current: () => boolean, previousStyle: string | null = null,
  style: EquationStyle = previous || previousStyle ? equationStyle(previousStyle) : defaultEquationStyle): Promise<void> {
  if (label !== null && parseEquationReference(label)?.label !== label) throw new Error("Invalid label");
  return updateAttributes(post, id, { [equationLabelAttribute]: previous, [equationStyleAttribute]: previousStyle },
    { [equationLabelAttribute]: label, [equationStyleAttribute]: label && style !== "section" ? style : null }, current);
}

export function saveEquationReference(post: KernelPostLike, id: string, previous: string | null,
  label: string | null, current: () => boolean, previousTemplate: string | null = null): Promise<void> {
  if (label !== null && parseEquationReference(label)?.label !== label) throw new Error("Invalid reference");
  return updateAttributes(post, id, { [equationRefAttribute]: previous, [referenceTemplateAttribute]: previousTemplate },
    { [equationRefAttribute]: label, [referenceTemplateAttribute]: label ? previousTemplate : null }, current);
}

export function saveReferenceFormat(post: KernelPostLike, id: string, ref: string,
  previous: string | null, value: string, current: () => boolean): Promise<void> {
  if (value && !isReferenceTemplate(value)) throw new Error("Invalid template");
  return updateAttributes(post, id, { [equationRefAttribute]: ref, [referenceTemplateAttribute]: previous },
    { [equationRefAttribute]: ref, [referenceTemplateAttribute]: value || null }, current);
}
