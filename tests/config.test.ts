import test from 'ava';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ConfigStore, type Config } from '#dist/config.js';
import { Keys } from '#dist/keys.js';
import type { Undefinedable } from '#dist/types.js';

test( 'validate returns empty array on defaultConfig', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const errors: string[] = ConfigStore.validate( config );
	t.deepEqual( errors, [] );
	t.is( config.bands.length, 0 );
	t.is( config.themes.length, 0 );
} );

test( 'validate detects duplicate bandKey in bands', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'Dark Pop', language: 'EN', bandName: '', comment: '' },
		{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'duplicate' ) ) );
} );

test( 'validate requires themes to be an array', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.themes = 'not an array';
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'themes' ) ) );
} );

test( 'validate requires themes to have valid band field', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.themes = [ { band: 123, enabled: true } ];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'band' ) ) );
} );

test( 'validate requires themes to have valid enabled field', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.themes = [ { band: 'test', enabled: 'yes' } ];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'enabled' ) ) );
} );

test( 'validate detects lookahead < 1', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.generation.lookahead = 0;
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'lookahead' ) ) );
} );

test( 'validate detects duration < 10', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.generation.audioDuration = 5;
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'duration' ) ) );
} );

test( 'validate accepts default quality of 2', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	t.is( config.generation.quality, 2 );
	t.deepEqual( ConfigStore.validate( config ), [] );
} );

test( 'validate detects out-of-range quality', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.generation.quality = 9;
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'quality' ) ) );
} );

test( 'validate tolerates a config missing quality (no wipe)', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	delete config.generation.quality;
	t.deepEqual( ConfigStore.validate( config ), [] );
} );

test( 'validate accepts a per-theme audioDuration in range', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = Keys.bandKey( 'dark pop', 'en' );
	config.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
	config.themes = [ { band: sk, prompt: 'rain', enabled: true, audioDuration: 120 } ];
	t.deepEqual( ConfigStore.validate( config ), [] );
} );

test( 'validate detects per-theme audioDuration out of range', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const sk: string = Keys.bandKey( 'dark pop', 'en' );
	config.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
	config.themes = [ { band: sk, prompt: 'rain', enabled: true, audioDuration: 5 } ];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'audioDuration' ) ) );
} );

test( 'validate accepts a streamListen on a different port', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.streamListen = { host: '0.0.0.0', port: 9000 };
	t.deepEqual( ConfigStore.validate( config ), [] );
} );

test( 'validate rejects streamListen equal to listen', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.streamListen = { host: config.listen.host, port: config.listen.port };
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'streamListen' ) ) );
} );

test( 'validate detects invalid audio.api', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.audio.api = 'suno' as any;
	const errors: string[] = ConfigStore.validate( config );
	t.true( 0 < errors.length );
} );

test( 'validate detects invalid listen.port', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.listen.port = 0;
	const errors: string[] = ConfigStore.validate( config );
	t.true( 0 < errors.length );
} );

test( 'validate detects non-integer listen.port', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.listen.port = 8008.5;
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'integer' ) ) );
} );

test( 'validate detects missing prompt', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [ { prompt: '', language: 'en', bandName: '', comment: '' } ];
	const errors: string[] = ConfigStore.validate( config );
	t.true( 0 < errors.length );
} );

test( 'load creates file with defaults on empty temp dir', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const store: ConfigStore = new ConfigStore( configPath );
		await store.load();
		const stat: any = await fs.stat( configPath );
		t.true( stat.isFile() );
		const content: string = await fs.readFile( configPath, 'utf8' );
		const loaded: any = JSON.parse( content );
		t.is( loaded.stationName, ConfigStore.defaultConfig().stationName );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'save and load round-trip config', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const store1: ConfigStore = new ConfigStore( configPath );
		const config: Config = ConfigStore.defaultConfig();
		config.stationName = 'Test Station';
		await store1.save( config );

		const store2: ConfigStore = new ConfigStore( configPath );
		await store2.load();
		t.is( store2.config.stationName, 'Test Station' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'save leaves no .tmp file', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const store: ConfigStore = new ConfigStore( configPath );
		const config: Config = ConfigStore.defaultConfig();
		await store.save( config );

		const files: string[] = await fs.readdir( tmpDir );
		t.false( files.some( ( f: string ) => f.endsWith( '.tmp' ) ) );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'validate accepts empty bandName', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'en', bandName: '', comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'bandName' ) ) );
} );

test( 'validate accepts non-empty bandName', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'en', bandName: 'The Testers', comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'bandName' ) ) );
} );

test( 'validate rejects non-string bandName', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'en', bandName: 123, comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'bandName' ) ) );
} );

test( 'validate rejects non-string comment', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'en', bandName: '', comment: 123 }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'comment' ) ) );
} );

test( 'entryForBandKey returns matching band after load', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const config: Config = ConfigStore.defaultConfig();
		const bKey: string = Keys.bandKey( 'dark pop', 'en' );
		config.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		config.themes = [ { band: bKey, prompt: 'rain', enabled: true } ];
		const store1: ConfigStore = new ConfigStore( configPath );
		await store1.save( config );

		const store2: ConfigStore = new ConfigStore( configPath );
		await store2.load();
		const band = store2.entryForBandKey( bKey );
		t.not( band, undefined );
		t.is( band?.prompt, 'dark pop' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'setBandName sets band name on matching band and persists', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const config: Config = ConfigStore.defaultConfig();
		const bKey: string = Keys.bandKey( 'dark pop', 'en' );
		config.bands = [ { prompt: 'dark pop', language: 'en', bandName: '', comment: '' } ];
		config.themes = [ { band: bKey, enabled: true } ];
		const store1: ConfigStore = new ConfigStore( configPath );
		await store1.save( config );

		const band = store1.entryForBandKey( bKey );
		t.not( band, undefined );
		if( band ) {
			await store1.setBandName( band, 'Test Band' );
		}

		const store2: ConfigStore = new ConfigStore( configPath );
		await store2.load();
		const name: Undefinedable<string> = store2.bandNameOf( bKey );
		t.is( name, 'Test Band' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'validate accepts exactly 2-letter ISO 639-1 language', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'it', bandName: '', comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'language' ) ) );
} );

test( 'validate rejects 3-letter language (BCP 47 not allowed)', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'ita', bandName: '', comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'language' ) ) );
} );

test( 'validate rejects 5-letter language (BCP 47 not allowed)', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'it-IT', bandName: '', comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'language' ) ) );
} );

test( 'validate rejects 1-letter language', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'i', bandName: '', comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'language' ) ) );
} );

test( 'validate accepts uppercase 2-letter language', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [
		{ prompt: 'test', language: 'EN', bandName: '', comment: '' }
	];
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'language' ) ) );
} );

test( 'validate accepts valid temperature', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.text = { url: 'http://localhost', apiKey: '', model: '', temperature: 1.0 };
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'temperature' ) ) );
} );

test( 'validate rejects temperature below 0.75', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.text = { url: 'http://localhost', apiKey: '', model: '', temperature: 0.5 };
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'temperature' ) ) );
} );

test( 'validate rejects temperature above 2', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.text = { url: 'http://localhost', apiKey: '', model: '', temperature: 2.5 };
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'temperature' ) ) );
} );

test( 'validate accepts temperature 0.75 (lower bound)', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.text = { url: 'http://localhost', apiKey: '', model: '', temperature: 0.75 };
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'temperature' ) ) );
} );

test( 'validate accepts temperature 2 (upper bound)', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.text = { url: 'http://localhost', apiKey: '', model: '', temperature: 2 };
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'temperature' ) ) );
} );

test( 'validate accepts undefined temperature', ( t ) => {
	const config: any = ConfigStore.defaultConfig();
	config.text = { url: 'http://localhost', apiKey: '', model: '' };
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'temperature' ) ) );
} );

test( 'load rejects invalid config and leaves file unchanged', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-inv-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const invalidContent: string = JSON.stringify( { stationName: '', dataDir: '' }, null, '\t' );
		// Write a file that is valid JSON but fails validation (empty stationName)
		await fs.writeFile( configPath, invalidContent );
		const store: ConfigStore = new ConfigStore( configPath );
		// load() must throw when encountering invalid config
		await t.throwsAsync( () => store.load() );
		// The file on disk must remain unchanged (still contains the invalid content)
		const onDiskContent: string = await fs.readFile( configPath, 'utf8' );
		t.is( onDiskContent, invalidContent );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'defaultConfig has reasoningEffort set to high', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	t.is( config.text.reasoningEffort, 'high' );
} );

test( 'validate accepts string reasoningEffort', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.text.reasoningEffort = 'medium';
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'reasoningEffort' ) ) );
} );

test( 'validate rejects non-string reasoningEffort', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const raw: unknown = { ...config, text: { ...config.text, reasoningEffort: 123 } };
	const errors: string[] = ConfigStore.validate( raw );
	t.true( errors.some( ( e: string ) => e.includes( 'reasoningEffort' ) ) );
} );

test( 'validate accepts band with no language field', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [ { prompt: 'test', bandName: '', comment: '' } ];
	const errors: string[] = ConfigStore.validate( config );
	t.false( errors.some( ( e: string ) => e.includes( 'language' ) ) );
} );

test( 'validate rejects band with malformed language', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	config.bands = [ { prompt: 'test', language: 'x', bandName: '', comment: '' } ];
	const errors: string[] = ConfigStore.validate( config );
	t.true( errors.some( ( e: string ) => e.includes( 'language' ) ) );
} );
