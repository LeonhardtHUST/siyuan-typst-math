/** Static equivalents of exact generated Function descriptors observed in the pinned Typst WASM.
 * This is deliberately not an evaluator: a different descriptor requires SDK review.
 * Keep the returned callable ordinary, fresh and constructible like a Function-constructor result.
 */
export function typstWasmStaticFunction(...descriptor: readonly string[]): (...args: unknown[]) => unknown {
  if (descriptor.length === 1) {
    if (descriptor[0] === "return 0") return function anonymous() { return 0; };
    if (descriptor[0] === "return true") return function anonymous() { return true; };
    if (descriptor[0] === "throw new Error('Dummy AccessModel, please initialize compiler with withAccessModel()')") {
      return function anonymous() { throw new Error("Dummy AccessModel, please initialize compiler with withAccessModel()"); };
    }
    if (descriptor[0] === "throw new Error('Dummy Registry, please initialize compiler with withPackageRegistry()')") {
      return function anonymous() { throw new Error("Dummy Registry, please initialize compiler with withPackageRegistry()"); };
    }
  } else if (descriptor.length === 2 && descriptor[0] === "path" && descriptor[1] === "return path") {
    return function anonymous(path: unknown) { return path; };
  }
  throw new TypeError("Unsupported pinned Typst WASM Function descriptor");
}
