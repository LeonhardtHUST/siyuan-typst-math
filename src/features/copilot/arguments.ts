const validId = /^\d{14}-[a-z0-9]{7}$/;
export class Refusal extends Error {}
export function check(ok: unknown, reason = "invalid-arguments"): asserts ok {
  if (!ok) throw new Refusal(reason);
}
export function optionalChoice<T extends string>(value: unknown, ...choices: T[]): T | undefined {
  if (value === undefined) return;
  const match = choices.find(choice => choice === value);
  check(match);
  return match;
}
export function id(value: unknown) {
  check(typeof value === "string" && validId.test(value));
  return value;
}

// Goja supports Web Crypto but may lack TextEncoder.
export async function digest(value: unknown, maxLength?: number) {
  const text = JSON.stringify(value);
  if (maxLength) check(text.length <= maxLength, "owner-too-large");
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; ++i) units[i] = text.charCodeAt(i);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", units.buffer));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}
