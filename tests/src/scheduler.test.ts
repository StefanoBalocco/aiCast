import test from 'ava';
import { Scheduler } from '#backend/scheduler.js';
import type { ThemeSlot } from '#backend/scheduler.js';
import { Keys } from '#backend/keys.js';
import type { Config } from '#backend/keys.js';
import { ConfigStore } from '#backend/config.js';
import { testBandId, textConfig } from './fixtures.js';

test( 'activeSlots filters disabled themes', ( t ) => {
	const sk: string = testBandId( 'test', 'en' );
	const config: Config = {
		stationName: 'test',
		listen: { host: '127.0.0.1', port: 8008 },
		dataDir: './data',
		bands: [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ],
		themes: [
			{ band: sk, prompt: 'rain', enabled: true },
			{ band: sk, prompt: 'love', enabled: false },
			{ band: sk, enabled: true }
		],
		audio: { url: '', apiKey: '', api: 'acestep', model: '' },
		text: textConfig(),
		generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
	};
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	t.is( slots.length, 2 );
	t.is( slots[ 0 ].prompt, 'rain' );
	t.is( slots[ 1 ].prompt, undefined );
} );

test( 'activeSlots preserves order', ( t ) => {
	const sk: string = testBandId( 'test', 'en' );
	const config: Config = {
		stationName: 'test',
		listen: { host: '127.0.0.1', port: 8008 },
		dataDir: './data',
		bands: [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ],
		themes: [
			{ band: sk, prompt: 'a', enabled: true },
			{ band: sk, prompt: 'b', enabled: true },
			{ band: sk, prompt: 'c', enabled: true }
		],
		audio: { url: '', apiKey: '', api: 'acestep', model: '' },
		text: textConfig(),
		generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
	};
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	t.is( slots.length, 3 );
	t.is( slots[ 0 ].prompt, 'a' );
	t.is( slots[ 1 ].prompt, 'b' );
	t.is( slots[ 2 ].prompt, 'c' );
} );

test( 'activeSlots exposes bandKey and themeKey', ( t ) => {
	const sk: string = testBandId( 'test', 'en' );
	const config: Config = {
		stationName: 'test',
		listen: { host: '127.0.0.1', port: 8008 },
		dataDir: './data',
		bands: [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ],
		themes: [
			{ band: sk, prompt: 'rain', enabled: true }
		],
		audio: { url: '', apiKey: '', api: 'acestep', model: '' },
		text: textConfig(),
		generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
	};
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	t.is( slots[ 0 ].bandKey, sk );
	t.is( slots[ 0 ].themeKey, Keys.themeKey( 'rain' ) );
} );

test( 'startAfterCursor returns 0 for no cursor', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [ { band: sk, prompt: 'a', enabled: true } ];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const pos: number = Scheduler.startAfterCursor( config, slots, undefined );
	t.is( pos, 0 );
} );

test( 'startAfterCursor returns 0 for empty slots', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [ { band: sk, prompt: 'a', enabled: false } ];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const pos: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'a' ), position: 0 } );
	t.is( pos, 0 );
} );

test( 'startAfterCursor uses the matching identity and ignores the stale position after an order change', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [
		{ band: sk, prompt: 'rain', enabled: true },
		{ band: sk, prompt: 'love', enabled: true },
		{ band: sk, enabled: true }
	];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const pos: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'love' ), position: 0 } );
	t.is( pos, 2 );
} );

test( 'startAfterCursor matches the instrumental identity regardless of the saved position', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [
		{ band: sk, prompt: 'rain', enabled: true },
		{ band: sk, enabled: true }
	];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const pos: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: 'instrumental', position: 10 } );
	t.is( pos, 2 );
} );

test( 'startAfterCursor skips a disabled middle row and starts at the following enabled row', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [
		{ band: sk, prompt: 'before', enabled: true },
		{ band: sk, prompt: 'live', enabled: false },
		{ band: sk, prompt: 'after', enabled: true }
	];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const pos: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'live' ), position: 1 } );
	t.is( pos, 1 );
	t.is( slots[ pos ].themeKey, Keys.themeKey( 'after' ) );
} );

test( 'startAfterCursor advances past two consecutive disabled rows to the following enabled row', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [
		{ band: sk, prompt: 'a', enabled: true },
		{ band: sk, prompt: 'disabledOne', enabled: false },
		{ band: sk, prompt: 'disabledTwo', enabled: false },
		{ band: sk, prompt: 'b', enabled: true }
	];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const posOne: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'disabledOne' ), position: 1 } );
	const posTwo: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'disabledTwo' ), position: 2 } );
	t.is( posOne, 1 );
	t.is( slots[ posOne ].themeKey, Keys.themeKey( 'b' ) );
	t.is( posTwo, 1 );
	t.is( slots[ posTwo ].themeKey, Keys.themeKey( 'b' ) );
} );

test( 'startAfterCursor walks from the saved position when the cursor identity was deleted from config', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [
		{ band: sk, prompt: 'a', enabled: true },
		{ band: sk, prompt: 'b', enabled: true },
		{ band: sk, prompt: 'c', enabled: true }
	];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const pos: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'deleted' ), position: 1 } );
	t.is( pos, 2 );
	t.is( slots[ pos ].themeKey, Keys.themeKey( 'c' ) );
} );

test( 'startAfterCursor normalizes an out-of-range saved position and wraps safely', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [
		{ band: sk, prompt: 'a', enabled: true },
		{ band: sk, prompt: 'b', enabled: true },
		{ band: sk, prompt: 'c', enabled: true }
	];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const posHigh: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'deleted' ), position: 4 } );
	const posNegative: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'deleted' ), position: -1 } );
	t.is( posHigh, 2 );
	t.is( slots[ posHigh ].themeKey, Keys.themeKey( 'c' ) );
	t.is( posNegative, 0 );
	t.is( slots[ posNegative ].themeKey, Keys.themeKey( 'a' ) );
} );

test( 'startAfterCursor wraps from a disabled final row to the first enabled theme', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [
		{ band: sk, prompt: 'a', enabled: true },
		{ band: sk, prompt: 'b', enabled: true },
		{ band: sk, prompt: 'c', enabled: false }
	];
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	const pos: number = Scheduler.startAfterCursor( config, slots, { bandKey: sk, themeKey: Keys.themeKey( 'c' ), position: 2 } );
	t.is( pos, 0 );
	t.is( slots[ pos ].themeKey, Keys.themeKey( 'a' ) );
} );

test( 'configPosition returns the full-config index of a matching theme', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [
		{ band: sk, prompt: 'rain', enabled: true },
		{ band: sk, prompt: 'love', enabled: false },
		{ band: sk, enabled: true }
	];
	t.is( Scheduler.configPosition( config, sk, Keys.themeKey( 'rain' ) ), 0 );
	t.is( Scheduler.configPosition( config, sk, Keys.themeKey( 'love' ) ), 1 );
	t.is( Scheduler.configPosition( config, sk, 'instrumental' ), 2 );
} );

test( 'configPosition returns -1 for an identity absent from config', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = testBandId( 'test', 'en' );
	config.bands = [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ];
	config.themes = [ { band: sk, prompt: 'rain', enabled: true } ];
	t.is( Scheduler.configPosition( config, sk, Keys.themeKey( 'nope' ) ), -1 );
	t.is( Scheduler.configPosition( config, testBandId( 'other', 'en' ), Keys.themeKey( 'rain' ) ), -1 );
} );

test( 'activeSlots carries per-theme audioDuration and leaves others undefined', ( t ) => {
	const sk: string = testBandId( 'test', 'en' );
	const config: Config = {
		stationName: 'test',
		listen: { host: '127.0.0.1', port: 8008 },
		dataDir: './data',
		bands: [ { id: sk, style: 'test', name: '', description: '', language: 'en' } ],
		themes: [
			{ band: sk, prompt: 'rain', enabled: true, audioDuration: 90 },
			{ band: sk, prompt: 'love', enabled: true }
		],
		audio: { url: '', apiKey: '', api: 'acestep', model: '' },
		text: textConfig(),
		generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
	};
	const slots: ThemeSlot[] = Scheduler.activeSlots( config );
	t.is( slots[ 0 ].audioDuration, 90 );
	t.is( slots[ 1 ].audioDuration, undefined );
} );
