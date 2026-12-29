// The slot service's Levels session wiring, kept beside the main service for the shared options shape.

import { dirname } from "node:path";

import type { INamProcessor } from "../../domain/backend/nam";
import { LiveLevelsService } from "./LiveLevelsService";
import { LiveLevelsSession } from "./LiveLevelsSession";
import type { LiveSlotService } from "./LiveSlotService";

export interface SlotLevelsOptions {
  library: { repository: { folder: string } };
  processor?: INamProcessor;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  platform?: NodeJS.Platform;
}

export function createSlotLevels(
  options: SlotLevelsOptions,
  service: Pick<LiveSlotService, "host" | "status">,
): LiveLevelsService {
  return new LiveLevelsService({
    session: new LiveLevelsSession(service.host),
    ...(options.processor ? { processor: options.processor } : {}),
    folder: dirname(options.library.repository.folder),
    ...(options.env ? { env: options.env } : {}),
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
    status: () => service.status(),
    emit: (messages) => service.host.push(...messages),
  });
}
