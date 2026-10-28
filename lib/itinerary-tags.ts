/** Normalize tag labels for comparison without changing the displayed spelling. */
export function normalizeItineraryTagName(name: string): string {
  return name.trim().replace(/\s+/gu, " ").toLocaleLowerCase("pt-BR");
}

/** An empty selection includes every item; otherwise any selected tag matches. */
export function matchesItineraryTags(itemTagIds: readonly string[], selectedTagIds: readonly string[]): boolean {
  return selectedTagIds.length === 0 || selectedTagIds.some((id) => itemTagIds.includes(id));
}
