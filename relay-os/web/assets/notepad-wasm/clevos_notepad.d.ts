/* tslint:disable */
/* eslint-disable */

/**
 * WASM / JS surface for `<clevos-notepad>`.
 */
export class NotepadWasm {
    free(): void;
    [Symbol.dispose](): void;
    charCount(): number;
    clear(): void;
    getText(): string;
    isDirty(): boolean;
    lineCount(): number;
    markSaved(): void;
    constructor();
    redo(): boolean;
    setText(value: string): void;
    statusLine(): string;
    undo(): boolean;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_notepadwasm_free: (a: number, b: number) => void;
    readonly notepadwasm_charCount: (a: number) => number;
    readonly notepadwasm_clear: (a: number) => void;
    readonly notepadwasm_getText: (a: number) => [number, number];
    readonly notepadwasm_isDirty: (a: number) => number;
    readonly notepadwasm_lineCount: (a: number) => number;
    readonly notepadwasm_markSaved: (a: number) => void;
    readonly notepadwasm_new: () => number;
    readonly notepadwasm_redo: (a: number) => number;
    readonly notepadwasm_setText: (a: number, b: number, c: number) => void;
    readonly notepadwasm_statusLine: (a: number) => [number, number];
    readonly notepadwasm_undo: (a: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
