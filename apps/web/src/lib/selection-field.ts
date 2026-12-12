export type SuggestField = "title" | "summary";

export interface SuggestFieldNode {
  nodeType?: number;
  getAttribute?(name: string): string | null;
  parentElement: SuggestFieldNode | null;
}

export function detectSuggestField(
  node: SuggestFieldNode | null
): SuggestField | null {
  let el: SuggestFieldNode | null =
    node && typeof node.getAttribute === "function"
      ? node
      : (node?.parentElement ?? null);
  while (el) {
    const field = el.getAttribute?.("data-suggest-field") ?? null;
    if (field === "title" || field === "summary") return field;
    el = el.parentElement;
  }
  return null;
}
