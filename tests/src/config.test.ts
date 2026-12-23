import test from 'ava';
import { promises as fs } from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ConfigStore } from '#backend/config.js';
import type { Band, Config, ConfigPatchResult } from '#backend/config.js';
import { Keys } from '#backend/keys.js';
import type { TextService } from '#backend/keys.js';
import type { Undefinedable } from '#backend/types.js';
import { testBandId } from './fixtures.js';

test( 'load creates file with defaults on empty temp dir', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const store: ConfigStore = new ConfigStore( configPath );
		await store.load();
		const stat: Stats = await fs.stat( configPath );
		t.true( stat.isFile() );
		const content: string = await fs.readFile( configPath, 'utf8' );
		const loaded: { stationName: string } = JSON.parse( content );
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

test( 'save leaves no temp file', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const store: ConfigStore = new ConfigStore( configPath );
		const config: Config = ConfigStore.defaultConfig();
		await store.save( config );

		const files: string[] = await fs.readdir( tmpDir );
		t.false( files.some( ( f: string ) => f.startsWith( 'config.json.tmp-' ) ) );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'entryForBandKey returns matching band by id after load', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const config: Config = ConfigStore.defaultConfig();
		const id: string = Keys.newId();
		config.bands = [ { id, style: 'dark pop', name: '', description: '', language: 'en' } ];
		config.themes = [ { band: id, prompt: 'rain', enabled: true } ];
		const store1: ConfigStore = new ConfigStore( configPath );
		await store1.save( config );

		const store2: ConfigStore = new ConfigStore( configPath );
		await store2.load();
		const band: Undefinedable<Band> = store2.entryForBandKey( id );
		t.not( band, undefined );
		t.is( band?.style, 'dark pop' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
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

test( 'defaultConfig has one local service with an empty model and no level', ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const id: string = config.text.active;
	t.regex( id, /^[0-9a-f]{32}$/ );
	t.deepEqual( config.text.services, [ { id, enabled: true, name: '', type: 'openai', url: 'http://localhost:8080/api/v1', apiKey: '', model: '' } ] );
	t.not( ConfigStore.defaultConfig().text.active, id );
} );

test( 'config.example.json is the default configuration with a fixed service id', async ( t ) => {
	const example: Config = JSON.parse( await fs.readFile( 'config.example.json', 'utf8' ) ) as Config;
	const expected: Config = ConfigStore.defaultConfig();
	expected.text.active = example.text.active;
	expected.text.services[ 0 ].id = example.text.active;
	t.deepEqual( example, expected );
} );

async function withConfigFile( content: unknown, run: ( path: string, text: string ) => Promise<void> ): Promise<void> {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const text: string = JSON.stringify( content );
		await fs.writeFile( configPath, text );
		await run( configPath, text );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
}

function libraryConfig(): Config {
	const config: Config = ConfigStore.defaultConfig();
	const id: string = testBandId( 'dark pop' );
	config.bands = [ { id, style: 'dark pop', name: '', description: '' } ];
	config.themes = [ { band: id, prompt: 'rain', enabled: true } ];
	return config;
}

test( 'load uses a valid file as it is, without writing it', async ( t ) => {
	const config: Config = libraryConfig();
	await withConfigFile( { ...config, extra: true }, async ( configPath: string, text: string ): Promise<void> => {
		const store: ConfigStore = new ConfigStore( configPath );
		await store.load();
		t.deepEqual( store.config, config );
		t.is( await fs.readFile( configPath, 'utf8' ), text );
		await t.throwsAsync( fs.stat( configPath + '.bak' ) );
	} );
} );

test( 'load refuses a file with one message per problem and leaves it as it is', async ( t ) => {
	const config: unknown = { ...libraryConfig(), bands: [ null ], themes: [ { band: 'x', enabled: true, audioDuration: '120' } ] };
	await withConfigFile( config, async ( configPath: string, text: string ): Promise<void> => {
		await t.throwsAsync( new ConfigStore( configPath ).load(), { message: `Invalid config file at ${ configPath }:\nbands[0] must be an object\nthemes[0].audioDuration must be an integer between 10 and 600` } );
		t.is( await fs.readFile( configPath, 'utf8' ), text );
	} );
} );

test( 'transact saves the checked configuration and refuses an invalid one', async ( t ) => {
	const saved: Config[] = [];
	const store: ConfigStore = new ConfigStore( '', async ( config: Config ): Promise<void> => {
		saved.push( config );
	} );
	const accepted: ConfigPatchResult = await store.transact( ( current: Config ): ConfigPatchResult => ( { config: { ...current, stationName: 'Other', extra: true } as Config } ) );
	t.deepEqual( accepted, { config: store.config } );
	t.deepEqual( saved, [ store.config ] );
	t.false( 'extra' in store.config );

	const refused: ConfigPatchResult = await store.transact( ( current: Config ): ConfigPatchResult => ( { config: { ...current, stationName: '' } } ) );
	t.deepEqual( refused, { errors: [ 'stationName must be a non-empty string' ] } );
	t.is( saved.length, 1 );
	t.is( store.config.stationName, 'Other' );
} );

test( 'setNameIfEmpty names a band that has no name', async ( t ) => {
	const config: Config = libraryConfig();
	const id: string = config.bands[ 0 ].id;
	await withConfigFile( config, async ( configPath: string ): Promise<void> => {
		const store: ConfigStore = new ConfigStore( configPath );
		await store.load();
		t.true( await store.setNameIfEmpty( id, 'First' ) );
		t.false( await store.setNameIfEmpty( id, 'Second' ) );
		t.false( await store.setNameIfEmpty( testBandId( 'gone' ), 'Third' ) );
		t.is( store.nameOf( id ), 'First' );
		const reloaded: ConfigStore = new ConfigStore( configPath );
		await reloaded.load();
		t.is( reloaded.nameOf( id ), 'First' );
	} );
} );

test( 'disableTextService turns that service off and saves', async ( t ) => {
	const config: Config = ConfigStore.defaultConfig();
	const other: TextService = { ...config.text.services[ 0 ], id: testBandId( 'other' ), url: 'http://other/v1' };
	config.text.services.push( other );
	await withConfigFile( config, async ( configPath: string ): Promise<void> => {
		const store: ConfigStore = new ConfigStore( configPath );
		await store.load();
		t.true( await store.disableTextService( config.text.services[ 0 ] ) );
		const onDisk: Config = JSON.parse( await fs.readFile( configPath, 'utf8' ) ) as Config;
		t.deepEqual( onDisk.text.services, [ { ...config.text.services[ 0 ], enabled: false }, other ] );
		t.deepEqual( store.config, onDisk );
	} );
} );

test( 'disableTextService leaves a changed or unknown service, without saving', async ( t ) => {
	const saved: Config[] = [];
	const store: ConfigStore = new ConfigStore( '', async ( config: Config ): Promise<void> => {
		saved.push( config );
	} );
	const service: TextService = store.config.text.services[ 0 ];

	t.false( await store.disableTextService( { ...service, apiKey: 'other' } ) );
	t.false( await store.disableTextService( { ...service, id: testBandId( 'unknown' ) } ) );
	t.is( saved.length, 0 );
	t.true( store.config.text.services[ 0 ].enabled );
} );

// ── Atomic and serialized persistence ──

test( 'save rejects when the tmp write fails and leaves memory and index unchanged', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-atomic-write-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		let failNextWrite: boolean = false;
		const store: ConfigStore = new ConfigStore( configPath, undefined, {
			...fs,
			writeFile: async ( filePath: Parameters<typeof fs.writeFile>[ 0 ], data: Parameters<typeof fs.writeFile>[ 1 ] ): Promise<void> => {
				if( failNextWrite ) {
					failNextWrite = false;
					throw new Error( 'injected write failure' );
				}
				await fs.writeFile( filePath, data );
			}
		} );
		const original: Config = ConfigStore.defaultConfig();
		original.stationName = 'Original Station';
		original.bands = [ { id: Keys.newId(), style: 'dark pop', name: '', description: 'kept', language: 'en' } ];
		await store.save( original );

		// Force the candidate temp write to fail deterministically via the seam
		failNextWrite = true;
		const candidate: Config = structuredClone( original );
		candidate.stationName = 'Candidate Station';
		await t.throwsAsync( () => store.save( candidate ) );

		t.is( store.config.stationName, 'Original Station' );
		t.is( store.config.bands.length, 1 );
		const band: Undefinedable<Band> = store.entryForBandKey( original.bands[ 0 ].id );
		t.not( band, undefined );
		t.is( band?.description, 'kept' );
		t.is( band?.name, '' );
		const files: string[] = await fs.readdir( tmpDir );
		t.false( files.some( ( f: string ) => f.startsWith( 'config.json.tmp-' ) ) );

		// A later valid write succeeds and then updates memory
		await store.save( candidate );
		t.is( store.config.stationName, 'Candidate Station' );
		const store2: ConfigStore = new ConfigStore( configPath );
		await store2.load();
		t.is( store2.config.stationName, 'Candidate Station' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'each persistence uses a unique candidate temp name', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-atomic-tmpname-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const tmpPaths: string[] = [];
		const store: ConfigStore = new ConfigStore( configPath, undefined, {
			...fs,
			writeFile: async ( filePath: Parameters<typeof fs.writeFile>[ 0 ], data: Parameters<typeof fs.writeFile>[ 1 ] ): Promise<void> => {
				tmpPaths.push( String( filePath ) );
				await fs.writeFile( filePath, data );
			}
		} );
		const alpha: Config = ConfigStore.defaultConfig();
		alpha.stationName = 'Alpha Station';
		const bravo: Config = structuredClone( alpha );
		bravo.stationName = 'Bravo Station';

		await store.save( alpha );
		await store.save( bravo );

		t.is( tmpPaths.length, 2 );
		t.true( tmpPaths[ 0 ].startsWith( configPath + '.tmp-' ) );
		t.not( tmpPaths[ 0 ], tmpPaths[ 1 ] );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'save rejects a final rename failure after backup prep and keeps primary, memory, and index', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-atomic-rename-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		let failFinalRename: boolean = false;
		let renameCalls: number = 0;
		const store: ConfigStore = new ConfigStore( configPath, undefined, {
			...fs,
			rename: async ( fromPath: Parameters<typeof fs.rename>[ 0 ], toPath: Parameters<typeof fs.rename>[ 1 ] ): Promise<void> => {
				renameCalls = renameCalls + 1;
				if( failFinalRename && 2 <= renameCalls ) {
					throw new Error( 'injected final rename failure' );
				}
				await fs.rename( fromPath, toPath );
			}
		} );
		const original: Config = ConfigStore.defaultConfig();
		original.stationName = 'Original Station';
		original.bands = [ { id: Keys.newId(), style: 'dark pop', name: '', description: 'kept', language: 'en' } ];
		await store.save( original );

		// Backup prep completes, then the final temp-over-primary rename fails
		failFinalRename = true;
		const candidate: Config = structuredClone( original );
		candidate.stationName = 'Candidate Station';
		await t.throwsAsync( () => store.save( candidate ) );

		t.is( store.config.stationName, 'Original Station' );
		const band: Undefinedable<Band> = store.entryForBandKey( original.bands[ 0 ].id );
		t.not( band, undefined );
		t.is( band?.description, 'kept' );
		t.is( band?.name, '' );

		// The primary and the .bak both still hold the original content
		const onDiskPrimary: { stationName: string } = JSON.parse( await fs.readFile( configPath, 'utf8' ) );
		t.is( onDiskPrimary.stationName, 'Original Station' );
		const onDiskBak: { stationName: string } = JSON.parse( await fs.readFile( configPath + '.bak', 'utf8' ) );
		t.is( onDiskBak.stationName, 'Original Station' );

		// No candidate temp remains after the failure
		const files: string[] = await fs.readdir( tmpDir );
		t.false( files.some( ( f: string ) => f.startsWith( 'config.json.tmp-' ) ) );

		// A fresh restart reads the original from disk, never the defaults
		const fresh: ConfigStore = new ConfigStore( configPath );
		await fresh.load();
		t.is( fresh.config.stationName, 'Original Station' );

		// A recovery write on the same store succeeds and then updates memory
		failFinalRename = false;
		await store.save( candidate );
		t.is( store.config.stationName, 'Candidate Station' );
		const store2: ConfigStore = new ConfigStore( configPath );
		await store2.load();
		t.is( store2.config.stationName, 'Candidate Station' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'save rejects a backup failure other than ENOENT and keeps memory and index', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-atomic-bak-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const store: ConfigStore = new ConfigStore( configPath );
		const original: Config = ConfigStore.defaultConfig();
		original.stationName = 'Original Station';
		original.bands = [ { id: Keys.newId(), style: 'dark pop', name: '', description: 'kept', language: 'en' } ];
		await store.save( original );

		// An existing .bak directory makes the backup copy fail with EISDIR.
		// Only ENOENT (no previous config) may be ignored: every other backup failure
		// must reject before the candidate is published.
		await fs.mkdir( configPath + '.bak' );
		const candidate: Config = structuredClone( original );
		candidate.stationName = 'Candidate Station';
		await t.throwsAsync( () => store.save( candidate ) );

		t.is( store.config.stationName, 'Original Station' );
		t.is( store.config.bands.length, 1 );
		const band: Undefinedable<Band> = store.entryForBandKey( original.bands[ 0 ].id );
		t.not( band, undefined );
		t.is( band?.description, 'kept' );
		t.is( band?.name, '' );

		// A later recovery write succeeds and then updates memory
		await fs.rmdir( configPath + '.bak' );
		await store.save( candidate );
		t.is( store.config.stationName, 'Candidate Station' );
		const store2: ConfigStore = new ConfigStore( configPath );
		await store2.load();
		t.is( store2.config.stationName, 'Candidate Station' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'a manual name save issued while the conditional persistence is paused wins on disk, memory, and index', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-nameif5-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const id: string = Keys.newId();

		let releaseGate: ( value: void ) => void = () => {};
		const gate: Promise<void> = new Promise( ( resolve: ( value: void ) => void ) => { releaseGate = resolve; } );
		let persistStarted: ( value: void ) => void = () => {};
		const started: Promise<void> = new Promise( ( resolve: ( value: void ) => void ) => { persistStarted = resolve; } );
		let gateNextPersist: boolean = false;

		const store: ConfigStore = new ConfigStore( configPath, async ( config: Config ): Promise<void> => {
			if( gateNextPersist ) {
				persistStarted();
				await gate;
			}
			await fs.writeFile( configPath, JSON.stringify( config, null, '\t' ) );
		} );
		const initial: Config = ConfigStore.defaultConfig();
		initial.bands = [ { id, style: 'dark pop', name: '', description: '', language: 'en' } ];
		initial.themes = [ { band: id, prompt: 'rain', enabled: true } ];
		await store.save( initial );

		// Invoke the conditional persistence and pause it mid-write
		gateNextPersist = true;
		const conditional: Promise<boolean> = store.setNameIfEmpty( id, 'LLM Name' );
		await started;
		gateNextPersist = false;

		// The manual PUT /api/bands equivalent lands while the conditional write is blocked
		const manual: Config = structuredClone( store.config );
		manual.bands[ 0 ].name = 'Manual Name';
		const manualSave: Promise<void> = store.save( manual );

		releaseGate();
		t.true( await conditional );
		await manualSave;

		t.is( store.nameOf( id ), 'Manual Name' );
		const band: Undefinedable<Band> = store.entryForBandKey( id );
		t.not( band, undefined );
		t.is( band?.name, 'Manual Name' );
		const onDisk: { bands: Array<Record<string, unknown>> } = JSON.parse( await fs.readFile( configPath, 'utf8' ) );
		t.is( onDisk.bands[ 0 ].name, 'Manual Name' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'two overlapping saves serialize and keep one consistent config', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-overlap-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		const store: ConfigStore = new ConfigStore( configPath );
		const original: Config = ConfigStore.defaultConfig();
		original.stationName = 'Original Station';
		await store.save( original );

		const alpha: Config = structuredClone( original );
		alpha.stationName = 'Alpha Station';
		const bravo: Config = structuredClone( original );
		bravo.stationName = 'Bravo Station';

		// Genuinely overlapping: neither save is awaited before the other is issued
		await Promise.all( [ store.save( alpha ), store.save( bravo ) ] );

		const onDisk: { stationName: string } = JSON.parse( await fs.readFile( configPath, 'utf8' ) );
		t.is( store.config.stationName, onDisk.stationName );
		t.true( 'Alpha Station' === store.config.stationName || 'Bravo Station' === store.config.stationName );
		const files: string[] = await fs.readdir( tmpDir );
		t.false( files.some( ( f: string ) => f.startsWith( 'config.json.tmp-' ) ) );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );

test( 'transact merges against the config current at execution time, after a blocked save completes', async ( t ) => {
	const tmpDir: string = await fs.mkdtemp( path.join( os.tmpdir(), 'aicast-transact-' ) );
	try {
		const configPath: string = path.join( tmpDir, 'config.json' );
		let releaseGate: ( value: void ) => void = () => {};
		const gate: Promise<void> = new Promise( ( resolve: ( value: void ) => void ) => { releaseGate = resolve; } );
		let persistStarted: ( value: void ) => void = () => {};
		const started: Promise<void> = new Promise( ( resolve: ( value: void ) => void ) => { persistStarted = resolve; } );
		let gateNextPersist: boolean = false;

		const store: ConfigStore = new ConfigStore( configPath, async ( config: Config ): Promise<void> => {
			if( gateNextPersist ) {
				persistStarted();
				await gate;
			}
			await fs.writeFile( configPath, JSON.stringify( config, null, '\t' ) );
		} );
		const initial: Config = ConfigStore.defaultConfig();
		initial.stationName = 'Initial Station';
		await store.save( initial );

		// A slow full save blocks mid-persist; the transact patch is queued behind it
		gateNextPersist = true;
		const slow: Config = structuredClone( initial );
		slow.stationName = 'Slow Station';
		const slowSave: Promise<void> = store.save( slow );
		await started;
		gateNextPersist = false;

		let seenStation: string = '';
		const patched: Promise<ConfigPatchResult> = store.transact( ( current: Config ): ConfigPatchResult => {
			seenStation = current.stationName;
			return { config: { ...current, stationName: 'Patched Station' } };
		} );

		releaseGate();
		await slowSave;
		const outcome: ConfigPatchResult = await patched;
		t.true( 'config' in outcome );
		t.is( seenStation, 'Slow Station' );
		t.is( store.config.stationName, 'Patched Station' );
		const onDisk: { stationName: string } = JSON.parse( await fs.readFile( configPath, 'utf8' ) );
		t.is( onDisk.stationName, 'Patched Station' );
	} finally {
		await fs.rm( tmpDir, { recursive: true } );
	}
} );
