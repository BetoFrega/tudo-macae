import { requestTypedSearch, unansweredSearch } from "./MuralSearch";

interface Choice {
  /** The search that must be on screen first. */
  search: string;
  href: string;
  nearbyType: boolean;
}

/** Outlives the link: the answer to the search can remove the list the type was chosen from. */
let waiting: Choice | undefined;

/** Holds a type chosen while a search is loading, so that the search enters history first and Back undoes one at a time. */
export function waitForTypedSearch(shown: string | undefined, hrefAfter: (search: string) => string, { nearbyType }: { nearbyType: boolean }): boolean {
  const search = unansweredSearch(shown);
  waiting = search === undefined ? undefined : { search, href: hrefAfter(search), nearbyType };
  if (waiting) requestTypedSearch();
  return waiting !== undefined;
}

/** The held choice, if this result answers its search. Any other result drops it. */
export function takeChoiceAfter(search: string | undefined): Choice | undefined {
  const choice = waiting;
  waiting = undefined;
  return choice?.search === (search ?? "") ? choice : undefined;
}
