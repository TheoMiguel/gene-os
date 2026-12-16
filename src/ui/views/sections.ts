/**
 * DOM ids of the sections a workspace proposal lands on. A proposal switches tool and fills a section in
 * further down the page, so it also scrolls that section into view; the ids live here so the view that owns
 * the section and the code that scrolls to it cannot drift apart.
 */

/** Automatic primer design, in the Primers & PCR view. */
export const designSectionId = (docId: string) => `${docId}-design`;

/** The fragment table of a digest, in the Digest & Gel view. */
export const fragmentSectionId = (docId: string) => `${docId}-fragments`;
