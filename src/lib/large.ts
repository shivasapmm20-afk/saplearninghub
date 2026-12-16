// Files over 50 MB can't go to GitHub; the backend keeps them in Google Drive
// (`<My Drive>/SAP Learning Hub/...`) and leaves a small `<name>.cloud.md` card.
export const GOOGLE_DRIVE_URL = "https://www.google.com/drive/download/";
export const MAX_MB = 50;
export const CARD_SUFFIX = ".cloud.md";

export const isCard = (path: string) => path.toLowerCase().endsWith(CARD_SUFFIX);
/** `Big.docx.cloud.md` -> `Big.docx` */
export const cardTarget = (path: string) => (isCard(path) ? path.slice(0, -CARD_SUFFIX.length) : path);
