// TONE3000 tray and publishable-key DTOs.

export interface ToneTrayState {
  [key: string]: unknown;
}

export interface ToneKeyStatus {
  file: string;
  saved: boolean;
}
