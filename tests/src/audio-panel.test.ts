import test from 'ava';
import type { ExecutionContext } from 'ava';
import { JSDOM } from 'jsdom';
import type Myopie from '@stefanobalocco/myopie.js';
import { recordTimers, settle } from './fixtures.js';

interface Sent {
	path: string;
	body: Record<string, unknown>;
}

interface Audio {
	url: string;
	apiKeySet: boolean;
	api: string;
	model: string;
}

interface Panel {
	doc: Document;
	station: string;
	sent: ( path: string ) => Record<string, unknown>[];
	control: ( selector: string ) => HTMLInputElement;
	models: () => string[];
	chosen: () => string;
	text: () => string;
	type: ( selector: string, value: string ) => Promise<void>;
	leave: ( selector: string ) => Promise<void>;
	pick: ( selector: string, value: string ) => Promise<void>;
	click: ( selector: string ) => Promise<void>;
	poll: () => Promise<void>;
}

interface Replies {
	models?: ( body: Record<string, unknown> ) => unknown;
	audioError?: () => unknown;
}

const url: string = 'input[name="audio-url"]';
const key: string = 'input[name="audio-api-key"]';
const api: string = 'select[name="audio-api"]';
const model: string = 'select[name="audio-model"]';
const steps: string = 'input[name="gen-inference-steps"]';
const refresh: string = '[data-action="refreshAudioModels"]';

const saved: Audio = { url: 'http://localhost:8080', apiKeySet: true, api: 'audio.cpp', model: 'ace-music-flash' };
const listed: unknown = { models: [ { id: 'ace-music-flash' }, { id: 'ace-step' } ] };

let _boots: number = 0;
let _stopTimers: () => void = (): void => {};

async function bootPanel( audio: Audio, replies: Replies = {}, generation: Record<string, unknown> = {} ): Promise<Panel> {
	// The renderer has one document for all the panels: the timers of the earlier
	// ones stop here, so that only the new panel draws on it.
	_stopTimers();
	_stopTimers = recordTimers();
	const dom: JSDOM = new JSDOM( '<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' } );
	const log: Sent[] = [];
	// A name of its own tells the requests of this panel from those of earlier ones.
	const station: string = 'Station ' + ( _boots + 1 );
	const config: Record<string, unknown> = {
		stationName: station,
		listen: { host: '127.0.0.1', port: 8008 },
		dataDir: './data',
		bands: [],
		themes: [],
		audio: audio,
		text: { active: '', services: [] },
		generation: { audioDuration: 180, lookahead: 1, ...generation }
	};
	globalThis.window = dom.window as unknown as Window & typeof globalThis;
	globalThis.document = dom.window.document;
	globalThis.Node = dom.window.Node;
	globalThis.HTMLElement = dom.window.HTMLElement;
	globalThis.Element = dom.window.Element;
	globalThis.location = dom.window.location;
	Object.defineProperty( globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true } );
	let tick: () => void = (): void => {};
	globalThis.setInterval = ( ( handler: () => void ): number => {
		tick = handler;
		return 0;
	} ) as unknown as typeof globalThis.setInterval;
	globalThis.fetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
		const path: string = input.toString();
		const body: Record<string, unknown> = 'string' === typeof init?.body ? JSON.parse( init.body ) : {};
		let payload: unknown = null;
		let status: number = 200;
		log.push( { path: path, body: body } );
		if( '/api/config' === path ) {
			payload = JSON.parse( JSON.stringify( config ) );
		} else if( '/api/status' === path ) {
			payload = { onAir: false, listeners: 0, readyCount: 0, generating: false, totalPlays: 0, textErrors: [], themeErrors: [], audioError: replies.audioError?.(), counts: [] };
		} else if( '/api/audio/models' === path ) {
			payload = await ( replies.models ?? ( (): unknown => listed ) )( body );
			status = payload ? 200 : 502;
		} else if( '/api/settings' === path ) {
			payload = {};
		}
		return new Response( JSON.stringify( payload ), { status: status } );
	};

	const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
	( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
	_boots++;
	await import( '#frontend/app.js?audio-panel-' + _boots );
	await settle();

	const doc: Document = dom.window.document;
	const control: Panel[ 'control' ] = ( selector: string ): HTMLInputElement => doc.querySelector( selector ) as HTMLInputElement;
	const emit: ( selector: string, name: string ) => Promise<void> = async ( selector: string, name: string ): Promise<void> => {
		control( selector ).dispatchEvent( new dom.window.Event( name, { bubbles: true } ) );
		await settle();
	};
	const type: Panel[ 'type' ] = async ( selector: string, value: string ): Promise<void> => {
		control( selector ).value = value;
		await emit( selector, 'input' );
	};
	return {
		doc: doc,
		station: station,
		control: control,
		sent: ( path: string ): Record<string, unknown>[] => log.filter( ( entry: Sent ): boolean => entry.path === path ).map( ( entry: Sent ): Record<string, unknown> => entry.body ),
		models: (): string[] => Array.from( doc.querySelectorAll( model + ' option' ) ).map( ( option: Element ): string => option.textContent ?? '' ),
		chosen: (): string => ( control( model ) as unknown as HTMLSelectElement ).value,
		text: (): string => doc.querySelector( '#panel-endpoints' )?.textContent ?? '',
		type: type,
		leave: ( selector: string ): Promise<void> => emit( selector, 'change' ),
		pick: async ( selector: string, value: string ): Promise<void> => {
			await type( selector, value );
			await emit( selector, 'change' );
		},
		click: async ( selector: string ): Promise<void> => {
			control( selector ).click();
			await settle();
		},
		poll: async (): Promise<void> => {
			tick();
			await settle();
		}
	};
}

test.serial( 'the model list loads with the configuration, without a saved key left untouched', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( saved );
	t.deepEqual( panel.sent( '/api/audio/models' ), [ { url: saved.url } ] );
	t.is( panel.control( api ).value, 'audio.cpp' );
	t.deepEqual( panel.models(), [ '—', 'ace-music-flash', 'ace-step' ] );
	t.is( panel.chosen(), 'ace-music-flash' );
	t.truthy( panel.control( refresh ) );
} );

test.serial( 'the other APIs show no model and ask for none', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( { ...saved, api: 'acestep' } );
	t.is( panel.doc.querySelector( model ), null );
	t.is( panel.doc.querySelector( refresh ), null );
	t.is( panel.sent( '/api/audio/models' ).length, 0 );

	await panel.pick( api, 'audio.cpp' );
	await settle( 450 );
	t.deepEqual( panel.sent( '/api/audio/models' ), [ { url: saved.url } ] );
	t.is( panel.chosen(), 'ace-music-flash' );

	await panel.pick( api, 'acestep.cpp' );
	t.is( panel.doc.querySelector( model ), null );
	await settle( 450 );
	t.is( panel.sent( '/api/audio/models' ).length, 1 );
} );

test.serial( 'address and key changes load the list after typing, a key once its field is left', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( saved );
	await panel.type( url, 'http://other:8080' );
	t.is( panel.sent( '/api/audio/models' ).length, 1 );
	await settle( 450 );
	t.deepEqual( panel.sent( '/api/audio/models' ).at( -1 ), { url: 'http://other:8080' } );

	await panel.type( key, 'typed' );
	await settle( 450 );
	t.is( panel.sent( '/api/audio/models' ).length, 2 );
	await panel.leave( key );
	await settle( 450 );
	t.deepEqual( panel.sent( '/api/audio/models' ).at( -1 ), { url: 'http://other:8080', apiKey: 'typed' } );

	await panel.click( '[data-action="removeAudioKey"]' );
	await settle( 450 );
	t.deepEqual( panel.sent( '/api/audio/models' ).at( -1 ), { url: 'http://other:8080', apiKey: '' } );

	await panel.click( refresh );
	t.is( panel.sent( '/api/audio/models' ).length, 5 );
} );

test.serial( 'a failed discovery shows inline and keeps the chosen model', async ( t: ExecutionContext ) => {
	let reply: unknown = listed;
	const panel: Panel = await bootPanel( saved, { models: (): unknown => reply } );
	t.false( panel.text().includes( 'Model discovery failed' ) );
	reply = null;
	await panel.click( refresh );
	t.true( panel.text().includes( 'Model discovery failed' ) );
	t.is( panel.chosen(), 'ace-music-flash' );
	reply = listed;
	await panel.click( refresh );
	t.false( panel.text().includes( 'Model discovery failed' ) );
} );

test.serial( 'a saved model outside the list stays visible and chosen', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( { ...saved, model: 'elsewhere' } );
	t.deepEqual( panel.models(), [ '—', 'ace-music-flash', 'ace-step', 'elsewhere' ] );
	t.is( panel.chosen(), 'elsewhere' );
	await panel.type( url, 'http://other:8080' );
	await settle( 450 );
	t.is( panel.chosen(), 'elsewhere' );
} );

test.serial( 'a model list that arrives after the address changed is discarded', async ( t: ExecutionContext ) => {
	let release: ( value: unknown ) => void = (): void => {};
	const panel: Panel = await bootPanel( saved, {
		models: ( body: Record<string, unknown> ): unknown => saved.url !== body.url ? listed : new Promise<unknown>( ( resolve: ( value: unknown ) => void ): void => {
			release = resolve;
		} )
	} );
	t.true( panel.control( model ).disabled );
	await panel.type( url, 'http://other:8080' );
	release( { models: [ { id: 'stale' } ] } );
	await settle();
	t.false( panel.models().includes( 'stale' ) );
	await settle( 450 );
	t.deepEqual( panel.models(), [ '—', 'ace-music-flash', 'ace-step' ] );
	t.false( panel.control( model ).disabled );
} );

test.serial( 'Save Endpoints sends the model of audio.cpp', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( saved );
	await panel.pick( model, 'ace-step' );
	await panel.click( '[data-action="saveEndpoints"]' );
	t.deepEqual( panel.sent( '/api/settings' )[ 0 ].audio, { url: saved.url, apiKeySet: true, api: 'audio.cpp', model: 'ace-step' } );
} );

test.serial( 'Save Endpoints keeps the chosen model with another API', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( saved );
	await panel.pick( model, 'ace-step' );
	await panel.pick( api, 'acestep' );
	await panel.click( '[data-action="saveEndpoints"]' );
	t.is( ( panel.sent( '/api/settings' )[ 0 ].audio as Audio ).model, 'ace-step' );
} );

test.serial( 'the last audio error shows while the status reports one', async ( t: ExecutionContext ) => {
	let audioError: unknown = 'the server is busy';
	const panel: Panel = await bootPanel( saved, { audioError: (): unknown => audioError } );
	await panel.poll();
	t.is( panel.doc.querySelector( '#panel-endpoints .endpoint-note' )?.textContent, 'Last audio error: the server is busy' );
	audioError = null;
	await panel.poll();
	t.false( panel.text().includes( 'Last audio error' ) );
	audioError = 7;
	await panel.poll();
	t.false( panel.text().includes( 'Last audio error' ) );
} );

test.serial( 'an absent number of inference steps is an empty field left out of the save', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( saved );
	t.is( panel.control( steps ).value, '' );
	t.is( panel.control( steps ).placeholder, 'Model default' );
	await panel.click( '[data-action="saveGeneration"]' );
	t.is( ( panel.sent( '/api/settings' )[ 0 ].generation as Record<string, unknown> ).inferenceSteps, undefined );
} );

test.serial( 'clearing the inference steps saves an empty text', async ( t: ExecutionContext ) => {
	const panel: Panel = await bootPanel( saved, {}, { inferenceSteps: 8 } );
	t.is( panel.control( steps ).value, '8' );
	await panel.pick( steps, '' );
	t.is( panel.control( steps ).value, '' );
	await panel.click( '[data-action="saveGeneration"]' );
	const own: Record<string, unknown>[] = panel.sent( '/api/settings' ).filter( ( body: Record<string, unknown> ): boolean => body.stationName === panel.station );
	t.deepEqual( own.map( ( body: Record<string, unknown> ): unknown => ( body.generation as Record<string, unknown> ).inferenceSteps ), [ '' ] );
} );
