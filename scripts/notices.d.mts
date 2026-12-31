export interface Notice {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly text: string;
}
export function readNotice(folder: string, textFolder: string): Notice;
export function noticesText(notices: readonly Notice[], extras?: readonly { readonly title: string; readonly text: string }[]): string;
export function collectNotices(): string;
