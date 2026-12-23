import test from 'ava';
import type { ExecutionContext } from 'ava';
import { JSDOM } from 'jsdom';
import type Myopie from '@stefanobalocco/myopie.js';
import { settle } from './fixtures.js';

const configPayload: Record<string, unknown> = {
	stationName: 'Test Station',
	listen: { host: '127.0.0.1', port: 8008 },
	dataDir: './data',
	bands: [ { bandKey: 'abc', name: 'Band A', style: 'dark pop', description: '', language: 'en' } ],
	themes: [ { band: 'abc', prompt: 'rain', enabled: true } ],
	audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep' },
	text: { active: 'a', services: [ { id: 'a', enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', apiKeySet: false, model: '' } ] },
	generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
};

const intervalStub: typeof globalThis.setInterval = ( (): number => 0 ) as unknown as typeof globalThis.setInterval;

interface BrowserGlobals {
	window: typeof globalThis.window;
	document: typeof globalThis.document;
	node: typeof globalThis.Node;
	htmlElement: typeof globalThis.HTMLElement;
	element: typeof globalThis.Element;
	location: typeof globalThis.location;
	navigator: typeof globalThis.navigator;
	fetch: typeof globalThis.fetch;
	setInterval: typeof globalThis.setInterval;
}

function captureGlobals(): BrowserGlobals {
	return {
		window: globalThis.window,
		document: globalThis.document,
		node: globalThis.Node,
		htmlElement: globalThis.HTMLElement,
		element: globalThis.Element,
		location: globalThis.location,
		navigator: globalThis.navigator,
		fetch: globalThis.fetch,
		setInterval: globalThis.setInterval
	};
}

function restoreGlobals( globals: BrowserGlobals ): void {
	globalThis.window = globals.window;
	globalThis.document = globals.document;
	globalThis.Node = globals.node;
	globalThis.HTMLElement = globals.htmlElement;
	globalThis.Element = globals.element;
	globalThis.location = globals.location;
	Object.defineProperty( globalThis, 'navigator', { value: globals.navigator, configurable: true, writable: true } );
	globalThis.fetch = globals.fetch;
	globalThis.setInterval = globals.setInterval;
}

interface BootResult {
	dom: JSDOM;
}

async function bootPanel( query: string, held: Promise<void> ): Promise<BootResult> {
	const dom: JSDOM = new JSDOM( '<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' } );
	globalThis.window = dom.window as unknown as Window & typeof globalThis;
	globalThis.document = dom.window.document;
	globalThis.Node = dom.window.Node;
	globalThis.HTMLElement = dom.window.HTMLElement;
	globalThis.Element = dom.window.Element;
	globalThis.location = dom.window.location;
	Object.defineProperty( globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true } );
	globalThis.setInterval = intervalStub;
	globalThis.fetch = async ( input: RequestInfo | URL, _init?: RequestInit ): Promise<Response> => {
		const url: string = 'string' === typeof input ? input : input.toString();
		let returnValue: Response;
		if( url.endsWith( '/api/config' ) ) {
			returnValue = new Response( JSON.stringify( configPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( url.endsWith( '/api/themes' ) ) {
			await held;
			returnValue = new Response( '{}', { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else {
			returnValue = new Response( '{}', { status: 404 } );
		}
		return returnValue;
	};

	// Myopie captures the document in a static field when its module first
	// loads, so every boot in this process must point that static at the fresh
	// DOM before the app module evaluates.
	const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
	( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
	await import( '#frontend/app.js?' + query );
	await settle();

	return { dom: dom };
}

test.serial( 'a save button is disabled only while its save runs', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		let release: () => void = (): void => {};
		const boot: BootResult = await bootPanel( 'save-gate', new Promise<void>( ( resolve: () => void ): void => {
			release = resolve;
		} ) );
		const doc: Document = boot.dom.window.document;
		const disabled: () => string[] = (): string[] => [ 'saveBands', 'saveThemes', 'saveEndpoints', 'saveGeneration', 'saveStream' ].filter( ( action: string ): boolean => ( doc.querySelector( `[data-action="${ action }"]` ) as HTMLButtonElement ).disabled );

		t.deepEqual( disabled(), [] );
		( doc.querySelector( '[data-action="saveThemes"]' ) as HTMLElement ).click();
		await settle();
		t.deepEqual( disabled(), [ 'saveThemes' ] );
		release();
		await settle();
		t.deepEqual( disabled(), [] );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );
