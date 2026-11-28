/** Keep requests for a bounded comparison on the shared scenario-batch operation. */
export function comparisonRequest(message: string) {
  return /\b(compare|comparison|versus|vs)\b/i.test(message) &&
    /\b(budgets?|radii|radius|fixed|relocating|relocation)\b/i.test(message) &&
    !/\b(saved|previous|previously|earlier)\b/i.test(message);
}

/** This can offer a review dialog; it never authorises a provider request. */
export function acquisitionRequested(message: string) {
  return /\b(acquire|acquisition|fetch new|obtain new)\b/i.test(message) &&
    !/\b(do not|don't|never|without|skip|avoid)\b[^.!?]{0,38}\b(acquir\w*|fetch\w*|request\w*)/i.test(message);
}

/** A generated receipt already contains cost, baseline, bounds and target status.
 * Leave the loop open for requests that also need a separate dashboard operation. */
export function standaloneGeneration(message: string) {
  return /\b(optimis\w*|optimiz\w*|generat\w*|find (?:a layout|the minimum))\b/i.test(message) &&
    !/\b(then|repeat|twice|again|sav\w*|report\w*|export\w*|csv|pdf|compare\w*|versus|phase\w*|priorit\w*|bin types?|highlight\w*|select\w*|hotspots?|uncovered|diagnostic\w*|paint\w*|edit\w*|drag\w*|undo|redo|alternatives?)\b/i.test(message);
}
