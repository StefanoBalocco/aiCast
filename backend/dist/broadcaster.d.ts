import type { Undefinedable } from './types.js';
export declare class IcyInjector {
    private _metaint;
    private _counter;
    constructor(metaint: number);
    push(chunk: Buffer, streamTitle: string): Buffer;
}
export interface NowPlaying {
    prompt: string;
    bandName: string;
    title: string;
    index: number;
    bandKey: string;
    themeKey: string;
    position: number;
}
export interface NextSong {
    audio: Buffer;
    meta: NowPlaying;
}
export type SongProvider = () => Promise<Undefinedable<NextSong>>;
export interface BroadcasterDeps {
    provider: SongProvider;
    onListenersChange: (count: number) => void;
    onSongStart?: (meta: NowPlaying) => Promise<void> | void;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
}
export declare class Broadcaster {
    private static readonly _aheadMs;
    private _provider;
    private _onListenersChange;
    private _onSongStart;
    private _sleep;
    private _now;
    private _listeners;
    private _onAir;
    private _current;
    private _senders;
    private _sent;
    private _soundEnd;
    private _loopRunning;
    private _wake;
    constructor(deps: BroadcasterDeps);
    get listeners(): number;
    get onAir(): boolean;
    get current(): Undefinedable<NowPlaying>;
    addListener(send: (chunk: Buffer) => void, wantsIcy: boolean): () => void;
    kick(): void;
    private static _deliver;
    private _unheard;
    private _playLoop;
}
