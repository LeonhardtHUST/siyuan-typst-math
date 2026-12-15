export function check(condition, message) {
  if (!condition) throw Error(message);
}

export function key(node, key, options = {}) {
  return !node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
}

export const tick = () => new Promise(resolve => setTimeout(resolve, 0));
