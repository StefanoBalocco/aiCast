import type { TextService } from './keys.js';
import type { Undefinedable } from './types.js';
export interface LlmSong {
    title: string;
    lyrics?: string;
}
type Api = 'chat' | 'responses' | 'messages';
export declare class Llm {
    private static _system;
    private static _userAgent;
    private readonly _apiKey;
    private readonly _onFailure;
    private readonly _temperature;
    private readonly _level;
    private readonly _sessionHeader;
    private readonly _callOptions;
    private readonly _logName;
    private readonly _models;
    private _resolvedApi;
    constructor(config: TextService, fetchImpl?: typeof fetch, onFailure?: (reason: string) => void);
    get resolvedApi(): Api | undefined;
    private static _errorCategory;
    static songFromResponse(raw: string, withLyrics: boolean): LlmSong;
    static nameFromResponse(raw: string): string;
    style(description: string, language: string): Promise<string>;
    bandName(style: string, language: string): Promise<string>;
    song(style: string, language: string, theme: Undefinedable<string>, durationSeconds: number): Promise<LlmSong>;
    private _parse;
    private _chat;
    private static _outcome;
    private _reason;
    private _request;
}
export {};
