// The Workbench's files inside the app: the library's NAM captures and pictures, the preset JSON, and Helix HLX/HLS/HLB
// containers. Electron's dialogs pick the files and this process talks to the backend: the page never reads a file
// itself. Free of Electron imports so node --test can drive it with fakes.

import fsp from "node:fs/promises";
import path from "node:path";

import type { LibraryChoice } from "../../shared/ipc/contracts";
import type { DropRequest } from "../../shared/ipc/contracts";
import type { ServerMessage } from "../../shared/protocol/messages";
import {
  attachmentName,
  collectNamFiles,
  DROPPED_FILES,
  MAX_DROP_FILES,
  MAX_HELIX_BYTES,
  MAX_IMPORT_BYTES,
  MAX_NAM_FOLDER_FILES,
  messagesFrom,
  notice,
  PICTURE_SIZE,
} from "./libraryFiles";

export interface FileFilter {
  name: string;
  extensions: string[];
}
export interface OpenDialogOptions {
  title?: string;
  properties?: string[];
  filters?: FileFilter[];
}
export interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: FileFilter[];
}
export interface DialogAdapter {
  showOpenDialog(window: unknown, options: OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }>;
  showSaveDialog(window: unknown, options: SaveDialogOptions): Promise<{ canceled: boolean; filePath?: string }>;
}
export interface NativeImageLike {
  isEmpty(): boolean;
  getSize(): { width: number; height: number };
  resize(options: { width: number; height: number; quality?: string }): NativeImageLike;
  toPNG(): Buffer;
}
export interface NativeImageAdapter {
  createFromPath(file: string): NativeImageLike;
}
export interface LibraryOptions {
  dialog: DialogAdapter;
  nativeImage: NativeImageAdapter;
  baseUrl: string;
  window?: unknown;
  fetchImpl?: typeof fetch;
}
export interface ILibraryDialogService {
  choose(choice: LibraryChoice): Promise<ServerMessage[]>;
  importDropped(request: DropRequest): Promise<ServerMessage[]>;
  exportPreset(): Promise<ServerMessage[]>;
  importJson(): Promise<ServerMessage[]>;
  openNative(): Promise<ServerMessage[]>;
  exportHls(): Promise<ServerMessage[]>;
  collectNam(folder: string, found?: string[], limit?: number): Promise<string[]>;
  uploadNamFiles(filePaths: string[]): Promise<ServerMessage[]>;
  importNamFolder(): Promise<ServerMessage[]>;
  exportCapture(id: string): Promise<ServerMessage[]>;
}

interface Reply {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export class LibraryDialogService implements ILibraryDialogService {
  private readonly dialog: DialogAdapter;
  private readonly nativeImage: NativeImageAdapter;
  private readonly baseUrl: string;
  private readonly window: unknown;
  private readonly fetchImpl: typeof fetch;

  constructor({
    dialog,
    nativeImage,
    baseUrl,
    window = null,
    fetchImpl = (...args) => fetch(...args),
  }: LibraryOptions) {
    this.dialog = dialog;
    this.nativeImage = nativeImage;
    this.baseUrl = baseUrl;
    this.window = window;
    this.fetchImpl = fetchImpl;
  }

  async choose(choice: LibraryChoice): Promise<ServerMessage[]> {
    if (!choice || typeof choice !== "object") return notice("Invalid file request.");
    switch (choice.kind) {
      case "nam":
        return this.importNam();
      case "namFolder":
        return this.importNamFolder();
      case "picture":
        return this.importPicture(choice.id);
      case "export":
        return this.exportCapture(String(choice.id ?? ""));
      default:
        return notice("File dialogs are not available in this view.");
    }
  }

  async importDropped(request: DropRequest): Promise<ServerMessage[]> {
    const drop = this.dropTarget(request);
    if (typeof drop === "string") return notice(drop);
    const files = Array.isArray(request?.paths) ? request.paths.filter((file) => typeof file === "string" && file) : [];
    if (!files.length) return notice("No files were dropped.");
    if (files.length > MAX_DROP_FILES)
      return notice(`Too many files were dropped; add at most ${MAX_DROP_FILES} at a time.`);
    return this.uploadFiles(files, drop.route, drop.extension, drop.label);
  }

  async collectNam(folder: string, found: string[] = [], limit: number = MAX_NAM_FOLDER_FILES): Promise<string[]> {
    return collectNamFiles(folder, found, limit);
  }

  async uploadNamFiles(filePaths: string[]): Promise<ServerMessage[]> {
    return this.uploadFiles(filePaths, "/api/library/import", ".nam", ".nam captures");
  }

  async importNam(): Promise<ServerMessage[]> {
    const files = await this.open({
      title: "Import NAM captures",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "NAM captures", extensions: ["nam"] }],
    });
    return files ? this.uploadNamFiles(files) : [];
  }

  async importNamFolder(): Promise<ServerMessage[]> {
    const folders = await this.open({
      title: "Import every .nam file in this folder and its subfolders",
      properties: ["openDirectory"],
    });
    if (!folders) return [];
    const files = await this.collectNam(folders[0] as string);
    return files.length ? this.uploadNamFiles(files) : notice("That folder has no .nam files.");
  }

  async importPicture(id: string | undefined): Promise<ServerMessage[]> {
    const files = await this.open({
      title: "Choose a picture",
      properties: ["openFile"],
      filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }],
    });
    if (!files) return [];
    const image = this.nativeImage.createFromPath(files[0] as string);
    if (image.isEmpty()) return notice("That image could not be read.");
    const small = this.shrink(image);
    return this.postJson("/api/library/picture", { id, data: small.toPNG().toString("base64") });
  }

  async exportCapture(id: string): Promise<ServerMessage[]> {
    if (!/^[0-9a-f]{64}$/.test(String(id || ""))) return notice("That capture cannot be exported.");
    const response = (await this.fetchImpl(this.url(`/api/library/${id}.nam`))) as unknown as Reply;
    if (!response.ok) return notice("The capture could not be exported.");
    const data = Buffer.from(await response.arrayBuffer());
    const target = await this.save({
      title: "Export the capture",
      defaultPath: attachmentName(response.headers.get("content-disposition")) || "hx-demo-capture.nam",
      filters: [{ name: "NAM capture", extensions: ["nam"] }],
    });
    if (!target) return [];
    await fsp.writeFile(target, data);
    return notice("Capture exported.");
  }

  async openNative(): Promise<ServerMessage[]> {
    const files = await this.open({
      title: "Open a Helix file",
      properties: ["openFile"],
      filters: [{ name: "Helix preset, setlist or bundle", extensions: ["hlx", "hls", "hlb"] }],
    });
    if (!files) return [];
    const data = await fsp.readFile(files[0] as string);
    if (!data.length || data.length > MAX_HELIX_BYTES) return notice("Invalid or oversized Helix container.");
    return this.postBytes(`/api/native/import?name=${encodeURIComponent(path.basename(files[0] as string))}`, data);
  }

  async importJson(): Promise<ServerMessage[]> {
    const files = await this.open({
      title: "Import a preset JSON",
      properties: ["openFile"],
      filters: [{ name: "HX Edit Unbound preset JSON", extensions: ["json"] }],
    });
    if (!files) return [];
    let document: unknown;
    try {
      document = JSON.parse(await fsp.readFile(files[0] as string, "utf8"));
    } catch {
      return notice("Import refused: the JSON file is not valid.");
    }
    const messages = await this.postJson("/api/preset", document);
    if (messages.some((message) => message && message.type === "notice")) return messages;
    return [...messages, ...notice("Preset JSON loaded into the current preset.")];
  }

  async exportPreset(): Promise<ServerMessage[]> {
    const response = (await this.fetchImpl(this.url("/api/preset.json"))) as unknown as Reply;
    if (!response.ok) return notice("The preset could not be exported.");
    const data = Buffer.from(await response.arrayBuffer());
    const target = await this.save({
      title: "Export the preset as JSON",
      defaultPath: attachmentName(response.headers.get("content-disposition")) || "hx-edit-unbound-demo.json",
      filters: [{ name: "HX Edit Unbound preset JSON", extensions: ["json"] }],
    });
    if (!target) return [];
    await fsp.writeFile(target, data);
    return notice("Preset JSON exported; nothing is sent to the Floor.");
  }

  async exportHls(): Promise<ServerMessage[]> {
    const response = (await this.fetchImpl(this.url("/api/native/export.hls"))) as unknown as Reply;
    if (!response.ok) return messagesFrom(await response.json().catch(() => null));
    const data = Buffer.from(await response.arrayBuffer());
    const suggested = attachmentName(response.headers.get("content-disposition")) || "hx-edit-unbound-demo.hlx";
    const target = await this.save(this.helixSaveOptions(suggested));
    if (!target) return [];
    await fsp.writeFile(target, data);
    return notice("Helix file exported.");
  }

  private dropTarget(
    request: DropRequest | null | undefined,
  ): { route: string; extension: string; label: string } | string {
    if (!request || typeof request !== "object" || !(request.kind in DROPPED_FILES)) return "Invalid drop request.";
    return DROPPED_FILES[request.kind];
  }

  private async uploadFiles(
    filePaths: string[],
    route: string,
    extension: string,
    label: string,
  ): Promise<ServerMessage[]> {
    const messages: ServerMessage[] = [];
    for (const file of filePaths) messages.push(...(await this.uploadFile(file, route, extension, label)));
    return messages;
  }

  private async uploadFile(file: string, route: string, extension: string, label: string): Promise<ServerMessage[]> {
    const name = path.basename(file);
    if (path.extname(name).toLowerCase() !== extension) return notice(`${name}: only ${label} can be imported here.`);
    try {
      const stat = await fsp.stat(file);
      if (!stat.isFile() || stat.size === 0) return notice(`${name}: the file is empty or unreadable.`);
      if (stat.size > MAX_IMPORT_BYTES) return notice(`${name}: the file is too large to import.`);
      return await this.postBytes(`${route}?name=${encodeURIComponent(name)}`, await fsp.readFile(file));
    } catch (error) {
      return notice(`${name} : ${(error as Error).message}`);
    }
  }

  private async postJson(route: string, body: unknown): Promise<ServerMessage[]> {
    const response = (await this.fetchImpl(this.url(route), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })) as unknown as Reply;
    return this.readReply(response);
  }

  private async postBytes(route: string, data: Buffer): Promise<ServerMessage[]> {
    const response = (await this.fetchImpl(this.url(route), {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: data as unknown as BodyInit,
    })) as unknown as Reply;
    return this.readReply(response);
  }

  private async readReply(response: Reply): Promise<ServerMessage[]> {
    if (!response.ok) return this.responseError(response);
    return messagesFrom(await response.json().catch(() => null));
  }

  private responseError(response: Reply): ServerMessage[] {
    return notice(
      response.status
        ? `The local Workbench server returned HTTP ${response.status}.`
        : "The local Workbench server refused the request.",
    );
  }

  private async open(options: OpenDialogOptions): Promise<string[] | null> {
    const picked = await this.dialog.showOpenDialog(this.window, options);
    return picked.canceled || !picked.filePaths.length ? null : picked.filePaths;
  }

  private async save(options: SaveDialogOptions): Promise<string | null> {
    const picked = await this.dialog.showSaveDialog(this.window, options);
    return picked.canceled || !picked.filePath ? null : picked.filePath;
  }

  private shrink(image: NativeImageLike): NativeImageLike {
    const { width, height } = image.getSize();
    const scale = Math.min(1, PICTURE_SIZE / Math.max(width, height));
    if (scale >= 1) return image;
    return image.resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      quality: "best",
    });
  }

  private helixSaveOptions(suggested: string): SaveDialogOptions {
    const extension = path.extname(suggested).toLowerCase();
    const kind = { ".hlx": "Helix preset", ".hls": "Helix setlist", ".hlb": "Helix bundle" }[extension];
    return {
      title: kind ? `Export ${kind} (${extension})` : "Export Helix file",
      defaultPath: suggested,
      filters: kind
        ? [{ name: kind, extensions: [extension.slice(1)] }]
        : [{ name: "Helix files", extensions: ["hlx", "hls", "hlb"] }],
    };
  }

  private url(route: string): string {
    return new URL(route, this.baseUrl).href;
  }
}

/** Compatibility factory for tests and callers that build the service from one options object. */
export function createLibrary(options: LibraryOptions): LibraryDialogService {
  return new LibraryDialogService(options);
}
