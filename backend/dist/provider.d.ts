import type { Band, Config } from './keys.js';
import type { NextOverride, PlayCursor } from './state.js';
import type { NextSong, SongProvider } from './broadcaster.js';
import type { Undefinedable } from './types.js';
export interface SongProviderDeps {
    configStore: {
        config: Config;
        entryForBandKey: (bandKey: string) => Undefinedable<Band>;
    };
    stateStore: {
        getCursor: () => Undefinedable<PlayCursor>;
        getNext: () => Undefinedable<NextOverride>;
        slotPlays: (bKey: string, tKey: string) => number;
        clearNext: () => Promise<void>;
        clearNextIf: (expected: NextOverride) => Promise<boolean>;
    };
    generator: {
        kick: () => void;
    };
    buildSong: (prompt: string, bKey: string, tKey: string, index: number) => Promise<Undefinedable<NextSong>>;
}
export declare function createSongProvider(deps: SongProviderDeps): SongProvider;
