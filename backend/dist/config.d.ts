import { promises as fs } from 'node:fs';
import type { Band, Config, TextService, Theme } from './keys.js';
import type { ConfigPatchResult } from './schema.js';
import type { Undefinedable } from './types.js';
export type { Config, Band, Theme, ConfigPatchResult };
type FsOps = Pick<typeof fs, 'writeFile' | 'copyFile' | 'rename' | 'rm'>;
export declare class ConfigStore {
    private _path;
    private _config;
    private _persistImpl;
    private _mutationTail;
    private _fsOps;
    private _tmpSeq;
    constructor(path: string, persist?: (config: Config) => Promise<void>, fsOps?: FsOps);
    static defaultConfig(): Config;
    get config(): Config;
    load(): Promise<void>;
    save(config: Config): Promise<void>;
    transact(patch: (current: Config) => ConfigPatchResult): Promise<ConfigPatchResult>;
    disableTextService(failed: TextService): Promise<boolean>;
    disableTheme(bandId: string, themeKey: string): Promise<boolean>;
    private _persist;
    private _candidateTmpPath;
    private _enqueueMutation;
    entryForBandKey(bandId: string): Undefinedable<Band>;
    nameOf(bandId: string): Undefinedable<string>;
    setNameIfEmpty(bandId: string, name: string): Promise<boolean>;
}
