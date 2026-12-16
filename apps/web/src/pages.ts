export const PAGES = [
  { id: "fleet", title: "Fleet" },
  { id: "printers", title: "Printers" },
] as const;

export type PageId = (typeof PAGES)[number]["id"];

export function pageFrom(hash: string): PageId {
  return PAGES.find(({ id }) => `#${id}` === hash)?.id ?? "fleet";
}
