// The live .hlx port: apply HX Edit preset documents through the unit's edit commands and export the edit buffer.

import { isRecord } from '../catalog/catalogRecord';
import {
  GRID_SIZE,
  K_BODY,
  K_BODY_MODEL,
  K_MODEL_CAB,
  K_MODEL_LINKED,
  SECTION_DSP,
  blockEnabled,
  blockModel,
  blockValues,
  decode,
  grid,
  isBlock,
} from '../helix/helixBlob';
import { Catalog, CatalogError, type CatalogSources, type ParamKind } from '../helix/hlxModels';
import { HlxConvertError, exportHlx, planHlx, type HlxPlan, type HlxPlanStep } from '../helix/hlxConvert';
import { asMap } from '../helix/wireMsgpack';
import type { WireMap } from '../helix/wireTypes';
import { notice } from '../session/messages';
import type { ServerMessage } from '../../../shared/protocol/messages';
import type { LiveNativeHost, LiveNativePort } from './liveTypes';

const SLOT_COUNT = SECTION_DSP.length * GRID_SIZE;
const WAIT_SECONDS = 2.5;
const POLL_SECONDS = 0.05;
const MAX_WARNINGS = 4;
const MAX_SKIPPED_TEXT = 500;
const PARAM_EPSILON = 2e-5;
const HLX_ONLY_NOTICE =
  'The live session imports .hlx presets; .hls and .hlb containers remain in the demo.';

type HlxPlanner = (
  document: string | Uint8Array,
  templateBlob: Uint8Array,
  catalog: Catalog,
) => HlxPlan;

type HlxExporter = (blob: Uint8Array, name: string, catalog: Catalog) => Uint8Array;

export interface LiveNativePortOptions {
  readonly catalog?: Catalog;
  readonly sources?: CatalogSources;
  readonly plan?: HlxPlanner;
  readonly exportDocument?: HlxExporter;
}

interface CheckedPlan {
  steps: HlxPlanStep[];
  warnings: string[];
}

interface AppliedParam {
  index: number;
  value: boolean | number;
  kind: ParamKind;
}

interface HlxRead {
  blob: Uint8Array;
  sections: WireMap;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function catalogFor(options: LiveNativePortOptions): Catalog {
  if (options.catalog) return options.catalog;
  try {
    return new Catalog(options.sources ?? {});
  } catch (error) {
    if (error instanceof CatalogError) throw new HlxConvertError(`catalog: ${errorText(error)}`);
    throw error;
  }
}

/** A native port over the same HX Edit resource files the Python converter reads. */
export function createLiveNativePort(options: LiveNativePortOptions): LiveNativePort {
  if (!options.catalog && !options.sources) {
    throw new Error('createLiveNativePort needs a Helix catalog or its resource sources.');
  }
  const planner = options.plan ?? planHlx;
  const exporter = options.exportDocument ?? exportHlx;
  return {
    importNative: (data, filename, host) =>
      importNative(options, planner, data, filename, host),
    exportNative: (_suffix, host) => exportNative(options, exporter, host),
  };
}

function importNative(
  options: LiveNativePortOptions,
  planner: HlxPlanner,
  data: Uint8Array,
  filename: string,
  host: LiveNativeHost,
): ServerMessage[] {
  if (!filename.toLowerCase().endsWith('.hlx')) return notice(HLX_ONLY_NOTICE);
  let plan: unknown;
  try {
    plan = planner(data, host.blob, catalogFor(options));
  } catch (error) {
    return notice(`The .hlx file could not be imported: ${errorText(error)}`);
  }
  const checked = checkPlan(plan, host.symbols);
  if ('error' in checked) return notice(checked.error);
  return applyPlan(host, checked.steps, checked.warnings);
}

function checkPlan(
  plan: unknown,
  symbols: readonly { symbol: string }[],
): CheckedPlan | { error: string } {
  const shape = planShape(plan);
  if (!shape) {
    return { error: 'The .hlx file could not be imported: its edit plan is incomplete.' };
  }
  if (shape.skipped.length > 0) return { error: skippedError(shape.skipped) };
  if (!shape.steps.every(step => validStep(step, symbols))) {
    return { error: 'The .hlx file could not be imported: its edit plan has an invalid step.' };
  }
  return {
    steps: (shape.steps as HlxPlanStep[]).map(step => ({
      ...step,
      paired: step.paired ?? null,
    })),
    warnings: warningList(shape.warnings),
  };
}

function planShape(plan: unknown): {
  steps: unknown[];
  skipped: unknown[];
  warnings: unknown;
} | null {
  if (!isRecord(plan)) return null;
  const { steps, skipped, warnings } = plan;
  if (!Array.isArray(steps) || !Array.isArray(skipped)) return null;
  return { steps, skipped, warnings };
}

function skippedError(skipped: readonly unknown[]): string {
  const text = skipped.map(item => String(item)).join('; ').slice(0, MAX_SKIPPED_TEXT);
  return `The .hlx file would lose content the converter could not place: ${text}`;
}

function warningList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(item => item)
    .map(item => String(item))
    .slice(0, MAX_WARNINGS);
}

function validStep(step: unknown, symbols: readonly { symbol: string }[]): boolean {
  if (!isRecord(step)) return false;
  const block = step['block'];
  const model = step['model'];
  return (
    Number.isInteger(block) &&
    (block as number) >= 0 &&
    (block as number) < SLOT_COUNT &&
    Number.isInteger(model) &&
    symbolAt(symbols, model as number) !== '' &&
    typeof step['enabled'] === 'boolean' &&
    Array.isArray(step['params'])
  );
}

function symbolAt(symbols: readonly { symbol: string }[], model: number): string {
  if (model < 0 || model >= symbols.length) return '';
  return symbols[model]?.symbol ?? '';
}

function applyPlan(host: LiveNativeHost, steps: HlxPlanStep[], warnings: string[]): ServerMessage[] {
  const original = host.blob;
  const expected = new Map<number, AppliedParam[]>();
  try {
    clearBlocks(host, original);
    for (const step of steps) {
      host.editor.setBlockModel(step.block, step.model, step.paired);
    }
    const afterModels = waitForHlx(host, steps, () => true);
    applySteps(host, steps, afterModels.sections, expected, warnings);
    const result = waitForHlx(host, steps, sections => valuesMatch(sections, steps, expected));
    return finishImport(host, result.blob, warnings);
  } catch (error) {
    return restoreAfterFailure(host, original, error);
  }
}

function clearBlocks(host: LiveNativeHost, original: Uint8Array): void {
  const { sections } = decode(original);
  for (const dsp of SECTION_DSP) {
    grid(sections, dsp).forEach((entry, index) => {
      if (isBlock(entry)) host.editor.clearBlock(dsp * GRID_SIZE + index);
    });
  }
}

function applySteps(
  host: LiveNativeHost,
  steps: HlxPlanStep[],
  sections: WireMap,
  expected: Map<number, AppliedParam[]>,
  warnings: string[],
): void {
  for (const step of steps) applyStep(host, step, sections, expected, warnings);
}

function applyStep(
  host: LiveNativeHost,
  step: HlxPlanStep,
  sections: WireMap,
  expected: Map<number, AppliedParam[]>,
  warnings: string[],
): void {
  const entry = slotEntry(sections, step.block);
  const stored = blockValues(entry).length;
  const applied: AppliedParam[] = [];
  for (const param of step.params.slice(0, stored)) {
    if (param.kind !== 'bool' && param.kind !== 'int' && param.kind !== 'float') {
      warnings.push(`block ${step.block}: parameter ${param.index} was left at its default`);
      continue;
    }
    const value = hlxParamValue(param.value, param.kind);
    host.editor.setBlockParam(step.block, param.index, value);
    applied.push({ index: param.index, value, kind: param.kind });
  }
  host.editor.setBlockEnabled(step.block, step.enabled);
  expected.set(step.block, applied);
}

function waitForHlx(
  host: LiveNativeHost,
  steps: HlxPlanStep[],
  ready: (sections: WireMap) => boolean,
): HlxRead {
  const deadline = host.clock.nowSeconds() + WAIT_SECONDS;
  for (;;) {
    const blob = host.editor.editBuffer();
    const found = matchingRead(blob, steps, ready);
    if (found) return found;
    if (host.clock.nowSeconds() >= deadline) {
      throw new Error('the unit did not keep the .hlx model changes');
    }
    host.clock.sleepSeconds(POLL_SECONDS);
  }
}

function matchingRead(
  blob: Uint8Array,
  steps: HlxPlanStep[],
  ready: (sections: WireMap) => boolean,
): HlxRead | null {
  try {
    const { sections } = decode(blob);
    if (!steps.every(step => sameModel(sections, step))) return null;
    return ready(sections) ? { blob, sections } : null;
  } catch {
    return null;
  }
}

function sameModel(sections: WireMap, step: HlxPlanStep): boolean {
  const entry = slotEntry(sections, step.block);
  if (!isBlock(entry) || blockModel(entry) !== step.model) return false;
  const body = asMap(entry.get(K_BODY));
  const ref = asMap(body?.get(K_BODY_MODEL));
  if (!ref) return false;
  if (ref.get(K_MODEL_LINKED) !== (step.paired !== null)) return false;
  return ref.get(K_MODEL_CAB) === (step.paired === null ? -1 : step.paired);
}

function slotEntry(sections: WireMap, block: number): WireMap {
  const dsp = Math.floor(block / GRID_SIZE);
  return grid(sections, dsp)[block % GRID_SIZE] as WireMap;
}

function valuesMatch(
  sections: WireMap,
  steps: HlxPlanStep[],
  expected: Map<number, AppliedParam[]>,
): boolean {
  for (const step of steps) {
    const entry = slotEntry(sections, step.block);
    if (!isBlock(entry) || blockEnabled(entry) !== step.enabled) return false;
    const values = blockValues(entry);
    const applied = expected.get(step.block) ?? [];
    if (!applied.every(param => valueMatches(values[param.index], param)))
      return false;
  }
  return true;
}

function valueMatches(found: unknown, applied: AppliedParam): boolean {
  if (applied.kind === 'bool') return Boolean(found) === applied.value;
  if (applied.kind === 'int') return toInt(found) === applied.value;
  const wanted = applied.value as number;
  return Math.abs(toNumber(found) - wanted) <= PARAM_EPSILON;
}

function toInt(found: unknown): number {
  if (typeof found === 'boolean') return found ? 1 : 0;
  if (typeof found === 'number') return Math.trunc(found);
  throw new Error('the unit returned a non-numeric .hlx parameter value');
}

function toNumber(found: unknown): number {
  if (typeof found === 'number') return found;
  if (typeof found === 'boolean') return found ? 1 : 0;
  throw new Error('the unit returned a non-numeric .hlx parameter value');
}

function hlxParamValue(value: unknown, kind: ParamKind): boolean | number {
  if (typeof value === 'boolean' || typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('the .hlx plan has a non-numeric parameter value');
  }
  if (kind === 'bool') return value !== 0;
  if (kind === 'int') return pythonRound(value);
  return value;
}

function pythonRound(value: number): number {
  const lower = Math.floor(value);
  const fraction = value - lower;
  if (fraction < 0.5) return lower;
  if (fraction > 0.5) return lower + 1;
  return lower % 2 === 0 ? lower : lower + 1;
}

function finishImport(
  host: LiveNativeHost,
  blob: Uint8Array,
  warnings: string[],
): ServerMessage[] {
  const messages = host.adoptNativeResult(blob);
  let note = 'The .hlx chain was applied as edit steps.';
  if (warnings.length > 0) note += ' Notes: ' + warnings.join('; ') + '.';
  note +=
    ' The preset’s old snapshot values, endpoints and assignments stayed; those recordings can still ' +
    'affect the new blocks, so review them before saving.';
  return [...messages, ...notice(note)];
}

function restoreAfterFailure(
  host: LiveNativeHost,
  original: Uint8Array,
  error: unknown,
): ServerMessage[] {
  try {
    host.editor.setEditBuffer(original, 0.5);
    host.restorePresetAfterNativeImport();
  } catch (restoreError) {
    return notice(
      `The .hlx edit failed and the edit buffer could not be restored: ` +
        `${errorText(error)}; ${errorText(restoreError)}`,
    );
  }
  return notice(`The unit did not take the .hlx edit; the previous edit buffer was restored: ${errorText(error)}`);
}

function exportNative(
  options: LiveNativePortOptions,
  exporter: HlxExporter,
  host: LiveNativeHost,
): [string, Uint8Array] | null {
  let data: Uint8Array;
  try {
    data = exporter(host.blob, host.presetName || '', catalogFor(options));
  } catch (error) {
    host.reportExportError?.(`The .hlx preset could not be exported: ${errorText(error)}`);
    return null;
  }
  host.reportExportError?.(null);
  const name = (host.presetName || 'HX Edit Unbound preset')
    .slice(0, 40)
    .replaceAll('/', '-');
  return [`${name}.hlx`, data];
}
