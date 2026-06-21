import { type Config, type Band, type Theme } from './keys.js';
import { type Undefinedable } from './types.js';
export type { Config, Band, Theme };
export declare class ConfigStore {
    private _path;
    private _config;
    private _bandIndex;
    constructor(path: string);
    static defaultConfig(): Config;
    static validate(raw: unknown): string[];
    get config(): Config;
    load(): Promise<void>;
    save(config: Config): Promise<void>;
    private _reindex;
    entryForBandKey(bKey: string): Undefinedable<Band>;
    bandNameOf(bKey: string): Undefinedable<string>;
    setBandName(band: Band, name: string): Promise<void>;
}
