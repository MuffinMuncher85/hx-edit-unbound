// The narrow Electron dialog shape the app's bootstraps ask for; no Electron import, so tests can provide it.

export interface MessageDialogOptions {
  type: "info" | "error";
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId?: number;
  cancelId?: number;
}

export interface DialogLike {
  showMessageBox(options: MessageDialogOptions): Promise<{ response: number }>;
  showOpenDialog(options: { title: string; properties: string[] }): Promise<{ canceled: boolean; filePaths: string[] }>;
}
