/* tslint:disable */
/* eslint-disable */

/**
 * WASM / JS surface for `<clevos-inbox>`.
 */
export class InboxWasm {
    free(): void;
    [Symbol.dispose](): void;
    getBoxFilter(): string;
    getBoxKeysJson(): string;
    getFilteredJson(): string;
    getHost(): string;
    getMessagesJson(): string;
    getSelectedId(): string | undefined;
    getSelectedJson(): string;
    getStatusFilter(): string;
    isDirty(): boolean;
    isReaderDirty(): boolean;
    markAllReadLocal(): void;
    markClean(): void;
    markReadLocal(id: string): boolean;
    constructor();
    setBoxFilter(box_id: string): void;
    setHost(host: string): void;
    setMessagesJson(json: string): boolean;
    setSelectedBody(body: string): void;
    setSelectedId(id?: string | null): void;
    setStatusFilter(filter: string): void;
    statusLine(): string;
    unreadCount(): number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_inboxwasm_free: (a: number, b: number) => void;
    readonly inboxwasm_getBoxFilter: (a: number) => [number, number];
    readonly inboxwasm_getBoxKeysJson: (a: number) => [number, number];
    readonly inboxwasm_getFilteredJson: (a: number) => [number, number];
    readonly inboxwasm_getHost: (a: number) => [number, number];
    readonly inboxwasm_getMessagesJson: (a: number) => [number, number];
    readonly inboxwasm_getSelectedId: (a: number) => [number, number];
    readonly inboxwasm_getSelectedJson: (a: number) => [number, number];
    readonly inboxwasm_getStatusFilter: (a: number) => [number, number];
    readonly inboxwasm_isDirty: (a: number) => number;
    readonly inboxwasm_isReaderDirty: (a: number) => number;
    readonly inboxwasm_markAllReadLocal: (a: number) => void;
    readonly inboxwasm_markClean: (a: number) => void;
    readonly inboxwasm_markReadLocal: (a: number, b: number, c: number) => number;
    readonly inboxwasm_new: () => number;
    readonly inboxwasm_setBoxFilter: (a: number, b: number, c: number) => void;
    readonly inboxwasm_setHost: (a: number, b: number, c: number) => void;
    readonly inboxwasm_setMessagesJson: (a: number, b: number, c: number) => number;
    readonly inboxwasm_setSelectedBody: (a: number, b: number, c: number) => void;
    readonly inboxwasm_setSelectedId: (a: number, b: number, c: number) => void;
    readonly inboxwasm_setStatusFilter: (a: number, b: number, c: number) => void;
    readonly inboxwasm_statusLine: (a: number) => [number, number];
    readonly inboxwasm_unreadCount: (a: number) => number;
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
