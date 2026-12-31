import type {
  INamProcessor,
  NamConvertInput,
  NamConvertOutput,
  NamJobOptions,
  NamMeasureInput,
  NamMeasureOutput,
  NamOptimizeInput,
  NamOptimizeOutput,
  NamRenderInput,
  NamRenderOutput,
  NamToolsDownloadInput,
  NamToolsOutput,
} from "../../../src/domain/backend/nam";

export interface FakeNamCall {
  method: string;
  input: unknown;
  options?: NamJobOptions;
}

export interface FakeLevelReadyOutput {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

export interface FakeLevelRecordOutput {
  ok: boolean;
  peak?: number;
  playing?: number;
  kept?: boolean;
  path?: string;
  error?: string;
  [key: string]: unknown;
}

type Handler<TInput, TOutput> = (
  input: TInput,
  options: NamJobOptions | undefined,
  fake: FakeNamProcessor,
) => TOutput | Promise<TOutput>;

export class FakeNamProcessor implements INamProcessor {
  readonly calls: FakeNamCall[] = [];
  readonly cancelled: string[] = [];
  disposed = false;
  onConvert?: Handler<NamConvertInput, NamConvertOutput>;
  onOptimize?: Handler<NamOptimizeInput, NamOptimizeOutput>;
  onRender?: Handler<NamRenderInput, NamRenderOutput>;
  onMeasure?: Handler<NamMeasureInput, NamMeasureOutput>;
  onToolsDownload?: Handler<NamToolsDownloadInput, NamToolsOutput>;
  onLevelReady?: Handler<Record<string, unknown>, FakeLevelReadyOutput>;
  onLevelRecord?: Handler<Record<string, unknown>, FakeLevelRecordOutput>;

  convert(input: NamConvertInput, options?: NamJobOptions): Promise<NamConvertOutput> {
    return this.run("convert", input, options, this.onConvert, { paths: [], entries: [] });
  }

  optimize(input: NamOptimizeInput, options?: NamJobOptions): Promise<NamOptimizeOutput> {
    return this.run("optimize", input, options, this.onOptimize, {});
  }

  render(input: NamRenderInput, options?: NamJobOptions): Promise<NamRenderOutput> {
    return this.run("render", input, options, this.onRender, {});
  }

  measure(input: NamMeasureInput, options?: NamJobOptions): Promise<NamMeasureOutput> {
    return this.run("measure", input, options, this.onMeasure, { lufs: -12, peak: -6 });
  }

  toolsDownload(input: NamToolsDownloadInput, options?: NamJobOptions): Promise<NamToolsOutput> {
    return this.run("tools_download", input, options, this.onToolsDownload, { done: true });
  }

  levelReady(input: Record<string, unknown> = {}, options?: NamJobOptions): Promise<FakeLevelReadyOutput> {
    return this.run("level_ready", input, options, this.onLevelReady, { ok: true });
  }

  levelRecord(input: Record<string, unknown>, options?: NamJobOptions): Promise<FakeLevelRecordOutput> {
    return this.run("level_record", input, options, this.onLevelRecord, {
      ok: true,
      peak: -20,
      playing: 10,
      kept: false,
    });
  }

  cancel(jobId: string): void {
    this.cancelled.push(jobId);
  }

  dispose(): Promise<void> {
    this.disposed = true;
    return Promise.resolve();
  }

  private async run<TInput, TOutput>(
    method: string,
    input: TInput,
    options: NamJobOptions | undefined,
    handler: Handler<TInput, TOutput> | undefined,
    fallback: TOutput,
  ): Promise<TOutput> {
    this.calls.push({ method, input, ...(options ? { options } : {}) });
    return handler ? handler(input, options, this) : fallback;
  }
}
