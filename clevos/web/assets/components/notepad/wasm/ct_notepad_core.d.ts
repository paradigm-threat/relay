/* tslint:disable */
/* eslint-disable */

export class NotepadWasm {
    free(): void;
    [Symbol.dispose](): void;
    charCount(): number;
    clear(): void;
    getMime(): string;
    getText(): string;
    /**
     * The view policy's initial mode for (`form`, `mime`, `name`) — the same
     * decision the desktop app makes, so web and native open identically.
     */
    static initialView(form: string, mime: string, name: string): string;
    isDirty(): boolean;
    /**
     * Whether the form factor may edit at all (TV is preview-only).
     */
    static isEditableForm(form: string, mime: string, name: string): boolean;
    isMarkdown(): boolean;
    lineCount(): number;
    markSaved(): void;
    constructor();
    /**
     * Open a file (web `openFile` payload: name/path/mime/text).
     */
    openFile(name: string, path: string, mime: string, text: string): void;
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
    readonly notepadwasm_getMime: (a: number, b: number) => void;
    readonly notepadwasm_getText: (a: number, b: number) => void;
    readonly notepadwasm_initialView: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly notepadwasm_isDirty: (a: number) => number;
    readonly notepadwasm_isEditableForm: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly notepadwasm_isMarkdown: (a: number) => number;
    readonly notepadwasm_lineCount: (a: number) => number;
    readonly notepadwasm_markSaved: (a: number) => void;
    readonly notepadwasm_new: () => number;
    readonly notepadwasm_openFile: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly notepadwasm_redo: (a: number) => number;
    readonly notepadwasm_setText: (a: number, b: number, c: number) => void;
    readonly notepadwasm_statusLine: (a: number, b: number) => void;
    readonly notepadwasm_undo: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export2: (a: number, b: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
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
