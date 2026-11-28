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
