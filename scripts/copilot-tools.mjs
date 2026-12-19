// Shared by the kernel build, ZIP gate and npm whitelist.
export const toolNames = [
  "formula_context", "formula_create", "formula_edit", "formula_number", "formula_convert",
  "formula_format", "formula_references", "formula_audit",
  "formula_settings", "formula_mode", "formula_export", "formula_symbols",
  "formula_outline", "formula_trace", "formula_usage", "formula_complete", "formula_check", "formula_debug", "formula_help",
  "search_equations", "resolve_equation_reference", "get_equation_backlinks",
  "insert_equation_reference", "inspect_equation_references", "repair_equation_reference",
];
export const copilotFiles = plugin => plugin?.kernels?.length
  ? ["kernel.js", ...toolNames.map(name => `skills/${name}/SKILL.md`)]
  : [];
