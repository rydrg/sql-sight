/**
 * The guides that the Help menu opens in the person's own browser. The window names a guide by its ID; the
 * shell looks up the address here, so no other address can be opened this way.
 * The addresses are those of the newest documents (the main branch). Installed copies depend on them: do not
 * rename or move these files.
 */
export const GUIDE_IDS = ["user_guide", "bi_publisher_setup"] as const;
export type GuideId = (typeof GUIDE_IDS)[number];

export const GUIDE_URLS: Readonly<Record<GuideId, string>> = {
  user_guide: "https://github.com/rydrg/sql-sight/blob/main/docs/user-guide.md",
  bi_publisher_setup: "https://github.com/rydrg/sql-sight/blob/main/docs/bi-publisher-setup.md",
};
