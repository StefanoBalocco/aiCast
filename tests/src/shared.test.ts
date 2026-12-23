import test from 'ava';
import assert from 'node:assert/strict';
import { ConfigStore } from '#backend/config.js';
import type { ConfigPatchResult } from '#backend/config.js';
import type { Config, TextService } from '#backend/keys.js';
import { Llm } from '#backend/llm.js';
import { Shared } from '#backend/shared.js';
import { memoryStore, testBandId, textConfig, textServiceId } from './fixtures.js';

const secondId: string = testBandId( 'second' );

test.serial( 'Shared.instance returns the same singleton across accesses', ( t ) => {
	const first: Shared = Shared.instance;
	const second: Shared = Shared.instance;
	t.is( first, second );
} );

test.serial( 'Shared constructor is private (compile-time enforced)', ( t ) => {
	// A public constructor would make `typeof Shared` satisfy a constructable
	// signature from outside the class; a private one is not assignable to it.
	// If the constructor ever becomes public, `check` resolves to `never` and
	// this assignment fails to compile, so the guard is enforced at build time.
	type SharedConstructor = typeof Shared;
	type AssertPrivateConstructor<T> = T extends new () => Shared ? never : true;
	const check: AssertPrivateConstructor<SharedConstructor> = true;
	t.true( check );
} );

test.serial( 'Shared.applyConfig sets the client for a usable active service and clears it otherwise', ( t ) => {
	Shared.applyConfig( memoryStore( textConfig() ) );
	t.truthy( Shared.instance.llm );

	Shared.applyConfig( memoryStore( textConfig( { model: '' } ) ) );
	t.is( Shared.instance.llm, undefined );

	Shared.applyConfig( memoryStore( textConfig( { type: 'anthropic' } ) ) );
	t.truthy( Shared.instance.llm );

	Shared.applyConfig( memoryStore( { active: '', services: [] } ) );
	t.is( Shared.instance.llm, undefined );
} );

// A store with a usable service, recording what it saves
function savingStore( saved: Config[], failure?: Error ): ConfigStore {
	const store: ConfigStore = new ConfigStore( '', async ( config: Config ): Promise<void> => {
		if( failure ) {
			throw failure;
		}
		saved.push( structuredClone( config ) );
	} );
	store.config.text = textConfig();
	return store;
}

// Answers the chat requests with the statuses in order, then with the last one
function answerWith( ...statuses: number[] ): () => void {
	const originalFetch: typeof fetch = globalThis.fetch;
	globalThis.fetch = async (): Promise<Response> => {
		const status: number = 1 < statuses.length ? statuses.shift()! : statuses[ 0 ];
		const body: unknown = 200 === status ? { id: 'x', object: 'chat.completion', created: 1, model: 'm', choices: [ { index: 0, message: { role: 'assistant', content: 'Test Band' }, finish_reason: 'stop' } ] } : { error: { message: 'no access' } };
		return new Response( JSON.stringify( body ), { status, headers: { 'Content-Type': 'application/json', 'retry-after-ms': '1' } } );
	};
	return (): void => {
		globalThis.fetch = originalFetch;
	};
}

// The disabling is saved after the request has failed
function settle(): Promise<void> {
	return new Promise( ( resolve: ( value: void ) => void ) => setImmediate( resolve ) );
}

// Fails a request of the client in use while a transaction that edits its service is being saved,
// then applies the saved settings, as PUT /api/settings does
async function failWhileSaving( saved: Config[], edit: ( service: TextService ) => void, prepare: ( store: ConfigStore ) => void = (): void => {} ): Promise<ConfigStore> {
	let release: () => void = (): void => {};
	const held: Promise<void> = new Promise( ( resolve: () => void ) => release = resolve );
	const store: ConfigStore = new ConfigStore( '', async ( config: Config ): Promise<void> => {
		await held;
		// A save takes a turn of the event loop, as a write to disk does
		await settle();
		saved.push( structuredClone( config ) );
	} );
	store.config.text = textConfig();
	prepare( store );
	const restore: () => void = answerWith( 401 );
	try {
		Shared.applyConfig( store );
		const llm: Llm = Shared.instance.llm!;
		const change: Promise<ConfigPatchResult> = store.transact( ( current: Config ): ConfigPatchResult => {
			edit( current.text.services[ 0 ] );
			return { config: current };
		} );
		await assert.rejects( llm.bandName( 'dark pop', 'en' ) );
		release();
		await change;
		Shared.applyConfig( store );
		// Waits for the transactions queued so far
		await store.transact( (): ConfigPatchResult => ( { errors: [] } ) );
		await settle();
	} finally {
		restore();
	}
	return store;
}

test.serial( 'A service corrected while its client fails stays on, with its new client', async ( t ) => {
	const saved: Config[] = [];
	const store: ConfigStore = await failWhileSaving( saved, ( service: TextService ): void => {
		service.apiKey = 'corrected';
	} );

	t.truthy( Shared.instance.llm );
	t.deepEqual( Shared.instance.textErrors, [] );
	t.true( store.config.text.services[ 0 ].enabled );
	t.true( saved.at( -1 )!.text.services[ 0 ].enabled );
} );

test.serial( 'A service saved unchanged while its client fails is turned off', async ( t ) => {
	const saved: Config[] = [];
	const store: ConfigStore = await failWhileSaving( saved, (): void => {} );

	t.is( Shared.instance.llm, undefined );
	t.deepEqual( Shared.instance.textErrors, [ { service: textServiceId, reason: 'invalid response (status 401): no access' } ] );
	t.false( store.config.text.services[ 0 ].enabled );
	t.false( saved.at( -1 )!.text.services[ 0 ].enabled );
} );

test.serial( 'A failed request turns the service in use off and saves the configuration, once', async ( t ) => {
	const saved: Config[] = [];
	const restore: () => void = answerWith( 401 );
	try {
		Shared.applyConfig( savingStore( saved ) );
		const llm: Llm = Shared.instance.llm!;
		await t.throwsAsync( () => llm.bandName( 'dark pop', 'en' ) );
		await t.throwsAsync( () => llm.bandName( 'dark pop', 'en' ) );
		await settle();

		t.is( Shared.instance.llm, undefined );
		t.deepEqual( Shared.instance.textErrors, [ { service: textServiceId, reason: 'invalid response (status 401): no access' } ] );
		t.is( saved.length, 1 );
		t.false( saved[ 0 ].text.services[ 0 ].enabled );
	} finally {
		restore();
	}
} );

test.serial( 'The late failure of a replaced client leaves the current one in use', async ( t ) => {
	const saved: Config[] = [];
	const restore: () => void = answerWith( 401 );
	try {
		const store: ConfigStore = savingStore( saved );
		Shared.applyConfig( store );
		const replaced: Llm = Shared.instance.llm!;
		Shared.applyConfig( store );
		await t.throwsAsync( () => replaced.bandName( 'dark pop', 'en' ) );
		await settle();

		t.truthy( Shared.instance.llm );
		t.deepEqual( Shared.instance.textErrors, [] );
		t.is( saved.length, 0 );
	} finally {
		restore();
	}
} );

test.serial( 'Shared.applyConfig clears the text errors', async ( t ) => {
	const restore: () => void = answerWith( 401 );
	try {
		Shared.applyConfig( savingStore( [] ) );
		await t.throwsAsync( () => Shared.instance.llm!.bandName( 'dark pop', 'en' ) );
		t.is( Shared.instance.textErrors.length, 1 );

		Shared.applyConfig( savingStore( [] ) );
		t.deepEqual( Shared.instance.textErrors, [] );
		t.truthy( Shared.instance.llm );
	} finally {
		restore();
	}
} );

test.serial( 'A request answered on retry keeps the service in use', async ( t ) => {
	const saved: Config[] = [];
	const restore: () => void = answerWith( 500, 200 );
	try {
		Shared.applyConfig( savingStore( saved ) );
		t.is( await Shared.instance.llm!.bandName( 'dark pop', 'en' ), 'Test Band' );
		await settle();

		t.truthy( Shared.instance.llm );
		t.deepEqual( Shared.instance.textErrors, [] );
		t.is( saved.length, 0 );
	} finally {
		restore();
	}
} );

test.serial( 'A failed save of the disabled service is logged', async ( t ) => {
	const lines: string[] = [];
	const originalLog: typeof console.log = console.log;
	console.log = ( ...args: unknown[] ): void => {
		lines.push( args.map( String ).join( ' ' ) );
	};
	const restore: () => void = answerWith( 401 );
	try {
		Shared.applyConfig( savingStore( [], Object.assign( new Error( 'secret-path' ), { code: 'EACCES' } ) ) );
		await t.throwsAsync( () => Shared.instance.llm!.bandName( 'dark pop', 'en' ) );
		await settle();

		t.true( lines.some( ( line: string ) => line.endsWith( 'gpt-4 disabled: tick Enabled in the panel to use it again' ) ), lines.join( ' | ' ) );
		t.true( lines.some( ( line: string ) => line.endsWith( 'saving the disabled service failed: Error (EACCES)' ) ), lines.join( ' | ' ) );
	} finally {
		restore();
		console.log = originalLog;
	}
} );

const noAccess: string = 'invalid response (status 401): no access';

// Adds a second usable service after the chosen one
function addSecond( store: ConfigStore ): ConfigStore {
	store.config.text.services.push( ...textConfig( { id: secondId, model: 'second-model', url: 'http://localhost:8081/v1' } ).services );
	return store;
}

test.serial( 'The next service takes over from a failed one, without repeating its request', async ( t ) => {
	const saved: Config[] = [];
	const lines: string[] = [];
	const originalLog: typeof console.log = console.log;
	console.log = ( ...args: unknown[] ): void => {
		lines.push( args.map( String ).join( ' ' ) );
	};
	const restore: () => void = answerWith( 401, 200 );
	try {
		const store: ConfigStore = addSecond( savingStore( saved ) );
		Shared.applyConfig( store );
		t.is( Shared.instance.textService, textServiceId );
		const failed: Llm = Shared.instance.llm!;
		await t.throwsAsync( () => failed.bandName( 'dark pop', 'en' ) );
		await settle();

		t.is( Shared.instance.textService, secondId );
		t.not( Shared.instance.llm, failed );
		t.is( store.config.text.active, textServiceId );
		t.deepEqual( saved.map( ( config: Config ): boolean[] => config.text.services.map( ( service: TextService ): boolean => service.enabled ) ), [ [ false, true ] ] );
		t.deepEqual( Shared.instance.textErrors, [ { service: textServiceId, reason: noAccess } ] );
		t.is( lines.filter( ( line: string ) => line.endsWith( 'second-model takes over' ) ).length, 1, lines.join( ' | ' ) );
		// The second answer is still there for the new client
		t.is( await Shared.instance.llm!.bandName( 'dark pop', 'en' ), 'Test Band' );
	} finally {
		restore();
		console.log = originalLog;
	}
} );

test.serial( 'With every service failed none is in use, until the chosen one is enabled again', async ( t ) => {
	const restore: () => void = answerWith( 401 );
	try {
		const store: ConfigStore = addSecond( savingStore( [] ) );
		Shared.applyConfig( store );
		await t.throwsAsync( () => Shared.instance.llm!.bandName( 'dark pop', 'en' ) );
		await settle();
		await t.throwsAsync( () => Shared.instance.llm!.bandName( 'dark pop', 'en' ) );
		await settle();

		t.is( Shared.instance.llm, undefined );
		t.is( Shared.instance.textService, undefined );
		t.deepEqual( Shared.instance.textErrors, [ { service: textServiceId, reason: noAccess }, { service: secondId, reason: noAccess } ] );

		store.config.text.services[ 0 ].enabled = true;
		Shared.applyConfig( store );
		t.is( Shared.instance.textService, textServiceId );
		t.deepEqual( Shared.instance.textErrors, [] );
	} finally {
		restore();
	}
} );

test.serial( 'A service saved unchanged while its client fails hands over to the next one', async ( t ) => {
	const saved: Config[] = [];
	const store: ConfigStore = await failWhileSaving( saved, (): void => {}, addSecond );

	t.truthy( Shared.instance.llm );
	t.is( Shared.instance.textService, secondId );
	t.deepEqual( Shared.instance.textErrors, [ { service: textServiceId, reason: noAccess } ] );
	t.false( store.config.text.services[ 0 ].enabled );
} );
