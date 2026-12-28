// Sender-checked IPC registration: each controller declares its channels and verifies which window sent the request.

import type { IpcMain, IpcMainInvokeEvent } from 'electron';

import type { InvokeChannel, InvokeRequest, InvokeResponse } from '../../shared/ipc/contracts';

export interface IpcWindow {
  isDestroyed(): boolean;
  webContents: { send(channel: string, ...args: unknown[]): unknown };
  close?(): void;
}

export interface IpcRouterOptions {
  ipcMain: Pick<IpcMain, 'handle'>;
  getMainWindow(): IpcWindow | null;
  getKeyWindow(): IpcWindow | null;
}

export interface IIpcController {
  register(router: IpcRouter): void;
}

export class IpcRouter {
  private readonly ipcMain: Pick<IpcMain, 'handle'>;
  private readonly getMainWindow: () => IpcWindow | null;
  private readonly getKeyWindow: () => IpcWindow | null;

  constructor({ ipcMain, getMainWindow, getKeyWindow }: IpcRouterOptions) {
    this.ipcMain = ipcMain;
    this.getMainWindow = getMainWindow;
    this.getKeyWindow = getKeyWindow;
  }

  handle<C extends InvokeChannel>(
    channel: C,
    handler: (event: IpcMainInvokeEvent, request: InvokeRequest<C>) => InvokeResponse<C> | Promise<InvokeResponse<C>>,
  ): void {
    this.ipcMain.handle(channel, (event, request) => handler(event, request as InvokeRequest<C>));
  }

  register(controller: IIpcController): void {
    controller.register(this);
  }

  isFromWorkbench(event: Pick<IpcMainInvokeEvent, 'sender'>): boolean {
    return this.isSender(this.getMainWindow(), event);
  }

  isFromKeyWindow(event: Pick<IpcMainInvokeEvent, 'sender'>): boolean {
    return this.isSender(this.getKeyWindow(), event);
  }

  mainWindow(): IpcWindow | null {
    return this.getMainWindow();
  }

  keyWindow(): IpcWindow | null {
    return this.getKeyWindow();
  }

  private isSender(window: IpcWindow | null, event: Pick<IpcMainInvokeEvent, 'sender'>): boolean {
    return !!window && !window.isDestroyed() && event.sender === window.webContents;
  }
}
