import test from 'ava';
import type { ExecutionContext } from 'ava';
import { JSDOM } from 'jsdom';
import type Myopie from '@stefanobalocco/myopie.js';
import { settle, stubPopover } from './fixtures.js';
import type { Nullable, Undefinedable } from '#frontend/types.js';

// A failed status poll must replace the display with the complete off-air
// default view: a non-OK /api/status response is an error payload, not a
// status model, so it must never reach normalization and must never leave
// the previous live status on screen. A rejected fetch, a malformed JSON
// body on a 200 response, a parsed but schema-invalid 200 JSON payload,
// and a 200 payload whose numeric counter fields fall outside the
// non-negative safe-integer domain are also failed polls and must behave
// the same way.

interface PanelStatusSlot {
	name: string;
	plays: number;
	enabled: boolean;
	live: boolean;
	next: boolean;
	nextForced: boolean;
}

interface PanelStatusCount {
	bandKey: string;
	style: string;
	name: string;
	language?: string;
	slots: PanelStatusSlot[];
}

interface PanelStatusCurrent {
	bandKey: string;
	themeKey: string;
	bandName: string;
	title: string;
	index: number;
	position: number;
}

interface PanelStatusPayload {
	onAir: boolean;
	listeners: number;
	current?: PanelStatusCurrent;
	readyCount: number;
	generating: boolean;
	totalPlays: number;
	textApi?: string;
	textErrors: { service: string; reason: string }[];
	themeErrors: { band: string; themeKey: string; reason: string }[];
	audioError?: string;
	textService?: string;
	counts: PanelStatusCount[];
}

interface StatusErrorPayload {
	error: string;
}

const configPayload: Record<string, unknown> = {
	stationName: 'Test Station',
	listen: { host: '127.0.0.1', port: 8008 },
	dataDir: './data',
	bands: [ { bandKey: 'abc', name: 'Band A', style: 'dark pop', description: '', language: 'en' } ],
	themes: [ { band: 'abc', prompt: 'rain', enabled: true } ],
	audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep' },
	text: { active: 'a', services: [ { id: 'a', enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', apiKeySet: false, model: 'gpt-4' } ] },
	generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
};

const statusPayload: PanelStatusPayload = {
	onAir: true,
	listeners: 2,
	current: { bandKey: 'abc', themeKey: 'rain', bandName: 'Band A', title: 'Rain Song', index: 0, position: 0 },
	readyCount: 3,
	generating: false,
	totalPlays: 5,
	textApi: 'chat',
	textErrors: [],
	themeErrors: [],
	counts: [
		{ bandKey: 'abc', style: 'dark pop', name: 'Band A', language: 'en', slots: [ { name: 'rain', plays: 5, enabled: true, live: true, next: false, nextForced: false } ] }
	]
};

const statusErrorPayload: StatusErrorPayload = { error: 'status unavailable' };

// Every numeric field at zero is a legal on-air status: zero listeners,
// nothing ready, no plays yet and the current song at position 0.
const zeroStatusPayload: PanelStatusPayload = {
	onAir: true,
	listeners: 0,
	current: { bandKey: 'abc', themeKey: 'rain', bandName: 'Band A', title: 'Rain Song', index: 0, position: 0 },
	readyCount: 0,
	generating: false,
	totalPlays: 0,
	textApi: 'chat',
	textErrors: [],
	themeErrors: [],
	counts: [
		{ bandKey: 'abc', style: 'dark pop', name: 'Band A', language: 'en', slots: [ { name: 'rain', plays: 0, enabled: true, live: true, next: false, nextForced: false } ] }
	]
};

interface FetchCall {
	url: string;
	method: string;
}

// How a later /api/status poll fails after the boot poll has delivered the
// live payload once: a 500 error payload, a rejected fetch, a malformed
// body, or a parsed 200 JSON value without the runtime status shape — the
// schema-invalid variants carry a top-level valid shape whose nested
// `current` object or count slot entries miss required primitive fields,
// and each numeric failure mode is one case object from
// `numericInvalidCases`, carrying exactly one counter field outside the
// safe non-negative integer domain. The `zero` mode is not a failure: both
// status polls deliver the all-zero payload that must stay valid.
type NumericInvalidField = 'listeners' | 'readyCount' | 'totalPlays' | 'current-index' | 'current-position' | 'slot-plays';
type StatusFailureMode = '500' | 'reject' | 'malformed' | 'empty' | 'invalid-current' | 'invalid-count' | 'invalid-text-error' | 'zero' | NumericInvalidCase;

// Each numeric case carries exactly one out-of-domain counter value
// inside one syntactically valid 200 JSON body: negative and fractional
// literals serialize normally, counters beyond Number.MAX_SAFE_INTEGER
// serialize as exact integers, and the JSON literal `1e999` parses to
// Infinity, so the runtime validator receives real numbers, never strings
// or nulls. One case per independently validated numeric field keeps the
// isolation: weakening the guard on one field fails exactly one case.
interface NumericInvalidCase {
	field: NumericInvalidField;
	title: string;
	buildBody: ( base: PanelStatusPayload ) => string;
}

const numericInvalidCases: Array<NumericInvalidCase> = [
	{
		field: 'listeners',
		title: 'a 200 status body with a negative listener count replaces the live display with the off-air defaults',
		buildBody: ( base: PanelStatusPayload ): string => JSON.stringify( { ...base, listeners: -1 } )
	},
	{
		field: 'readyCount',
		title: 'a 200 status body with a fractional ready count replaces the live display with the off-air defaults',
		buildBody: ( base: PanelStatusPayload ): string => JSON.stringify( { ...base, readyCount: 2.5 } )
	},
	{
		field: 'totalPlays',
		title: 'a 200 status body with a total play counter beyond the safe integer range replaces the live display with the off-air defaults',
		buildBody: ( base: PanelStatusPayload ): string => JSON.stringify( { ...base, totalPlays: Number.MAX_SAFE_INTEGER + 1 } )
	},
	{
		field: 'current-index',
		title: 'a 200 status body with an infinite current song index replaces the live display with the off-air defaults',
		buildBody: ( base: PanelStatusPayload ): string => JSON.stringify( { ...base, current: { ...base.current, index: -1 } } ).replace( '"index":-1', '"index":1e999' )
	},
	{
		field: 'current-position',
		title: 'a 200 status body with a fractional current song position replaces the live display with the off-air defaults',
		buildBody: ( base: PanelStatusPayload ): string => JSON.stringify( { ...base, current: { ...base.current, position: 1.5 } } )
	},
	{
		field: 'slot-plays',
		title: 'a 200 status body with a slot play counter beyond the safe integer range replaces the live display with the off-air defaults',
		buildBody: ( base: PanelStatusPayload ): string => JSON.stringify( { ...base, counts: [ { ...base.counts[ 0 ], slots: [ { ...base.counts[ 0 ].slots[ 0 ], plays: Number.MAX_SAFE_INTEGER + 1 } ] } ] } )
	}
];

const intervalStub: typeof globalThis.setInterval = ( (): number => 0 ) as unknown as typeof globalThis.setInterval;

// Render counting: Myopie.prototype.render is wrapped once so tests can
// prove a poll cycle renders the recovered view exactly once; the wrapper
// only counts and always delegates to the original implementation.
interface RenderCounter {
	count: number;
}

const renderCounter: RenderCounter = { count: 0 };
let myopieRenderOriginal: Nullable<() => boolean> = null;

function installRenderCounter( myopieClass: typeof Myopie ): void {
	if( !myopieRenderOriginal ) {
		myopieRenderOriginal = myopieClass.prototype.render;
		myopieClass.prototype.render = function( this: Myopie ): boolean {
			renderCounter.count++;
			return ( myopieRenderOriginal as () => boolean ).call( this );
		};
	}
}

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
	fetchLog: FetchCall[];
}

async function bootPanel( query: string, failureMode: StatusFailureMode = '500', fetchOverride?: typeof globalThis.fetch ): Promise<BootResult> {
	const dom: JSDOM = new JSDOM( '<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' } );
	globalThis.window = dom.window as unknown as Window & typeof globalThis;
	globalThis.document = dom.window.document;
	globalThis.Node = dom.window.Node;
	globalThis.HTMLElement = dom.window.HTMLElement;
	globalThis.Element = dom.window.Element;
	globalThis.location = dom.window.location;
	Object.defineProperty( globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true } );
	globalThis.setInterval = intervalStub;
	stubPopover( globalThis.window );

	const fetchLog: FetchCall[] = [];
	globalThis.fetch = fetchOverride ? fetchOverride : async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
		const url: string = 'string' === typeof input ? input : input.toString();
		fetchLog.push( { url: url, method: init?.method ?? 'GET' } );
		let returnValue: Response;
		if( url.endsWith( '/api/config' ) ) {
			returnValue = new Response( JSON.stringify( configPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
	} else if( url.endsWith( '/api/status' ) ) {
		if( 2 > fetchLog.filter( ( call: FetchCall ): boolean => call.url.endsWith( '/api/status' ) ).length ) {
			const bootPayload: PanelStatusPayload = 'zero' === failureMode ? zeroStatusPayload : statusPayload;
			returnValue = new Response( JSON.stringify( bootPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( 'reject' === failureMode ) {
				throw new Error( 'status fetch rejected' );
			} else if( 'malformed' === failureMode ) {
				returnValue = new Response( '<!doctype html><html><body>gateway junk</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } } );
		} else if( 'empty' === failureMode ) {
			returnValue = new Response( '{}', { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( 'invalid-current' === failureMode ) {
			const invalidCurrent: Record<string, unknown> = { ...statusPayload, current: { bandKey: 'abc', themeKey: 'rain' } };
			returnValue = new Response( JSON.stringify( invalidCurrent ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( 'invalid-count' === failureMode ) {
			const invalidCount: Record<string, unknown> = {
				...statusPayload,
				counts: [
					{ bandKey: 'abc', style: 'dark pop', name: 'Band A', language: 'en', slots: [ { name: 'rain', plays: 5, enabled: true, live: true, next: false } ] }
				]
			};
			returnValue = new Response( JSON.stringify( invalidCount ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( 'invalid-text-error' === failureMode ) {
			returnValue = new Response( JSON.stringify( { ...statusPayload, textErrors: [ { service: 'a' } ] } ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( 'object' === typeof failureMode ) {
			returnValue = new Response( failureMode.buildBody( statusPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( 'zero' === failureMode ) {
			returnValue = new Response( JSON.stringify( zeroStatusPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else {
				returnValue = new Response( JSON.stringify( statusErrorPayload ), { status: 500, headers: { 'Content-Type': 'application/json' } } );
			}
		} else {
			returnValue = new Response( '{}', { status: 200, headers: { 'Content-Type': 'application/json' } } );
		}
		return returnValue;
	};

	// Myopie captures the document in a static field when its module first
	// loads, so every boot in this process must point that static at the fresh
	// DOM before the app module evaluates.
	const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
	( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
	installRenderCounter( MyopieClass );
	await import( '#frontend/app.js?' + query );
	await settle();
	renderCounter.count = 0;

	return { dom: dom, fetchLog: fetchLog };
}

// Presses the reset-all button and answers its question. The render counter
// starts at the answer, so it counts what the answer causes.
function resetAll( doc: Document, button: HTMLButtonElement ): void {
	button.click();
	renderCounter.count = 0;
	( doc.querySelector( '[data-action="answerYes"]' ) as HTMLElement ).click();
}

test.serial( 'a 500 status poll replaces the live display with the off-air defaults', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	const savedConsoleError: typeof console.error = console.error;
	const errorLog: unknown[][] = [];
	console.error = ( ...args: unknown[] ): void => {
		errorLog.push( args );
	};
	try {
		const boot: BootResult = await bootPanel( 'status-poll-500' );
		const doc: Document = boot.dom.window.document;

		t.is( doc.querySelector( '.air-state' )?.textContent, 'Live', 'the boot poll must render the live air state first' );
		t.is( doc.querySelector( '.lamp' )?.getAttribute( 'class' ), 'lamp on', 'the boot poll must light the lamp' );
		t.is( doc.querySelector( '.listener-count' )?.textContent, '2', 'the boot poll must render the live listener count' );

		const resetAllBtn: Nullable<HTMLButtonElement> = doc.querySelector( '[data-action="resetAll"]' ) as Nullable<HTMLButtonElement>;
		t.truthy( resetAllBtn, 'the reset-all button must render' );
		if( resetAllBtn ) {
			resetAll( doc, resetAllBtn );
		}
		await settle();

		t.true( boot.fetchLog.some( ( call: FetchCall ): boolean => call.url.endsWith( '/api/reset' ) && 'POST' === call.method ), 'the confirmed reset must post its mutation' );
		const statusPolls: number = boot.fetchLog.filter( ( call: FetchCall ): boolean => call.url.endsWith( '/api/status' ) ).length;
		t.true( 2 <= statusPolls, 'a second status poll must have run after the reset' );
		t.is( doc.querySelector( '.air-state' )?.textContent, 'Off air', 'the failed poll must replace the live text with the off-air default' );
		t.is( doc.querySelector( '.lamp' )?.getAttribute( 'class' ), 'lamp', 'the failed poll must turn the lamp off' );
		t.is( doc.querySelector( '.listener-count' )?.textContent, '0', 'the failed poll must reset the listener display to the default' );
		t.true( !doc.querySelector( 'progress' ), 'the failed poll must hide the ready progress again' );
		t.is( errorLog.length, 1, 'the failed non-OK poll must log its failure exactly once while installing the off-air defaults' );
		t.is( renderCounter.count, 1, 'the failed poll must render the recovered view exactly once' );
	} finally {
		console.error = savedConsoleError;
		restoreGlobals( savedGlobals );
	}
} );

// Every failed poll path — rejected fetch, malformed 200 JSON, non-OK — must
// clear the stale live metadata (band name and song title) together with the
// air state, and must be handled inside poll(): the error is logged once by
// the catch path and never escapes as an uncaught rejection.
function segValues( doc: Document ): Array<Nullable<string>> {
	return Array.from( doc.querySelectorAll( '.seg-value' ) ).map( ( el: Element ): Nullable<string> => el.textContent );
}

function assertFailedPollDefaults( t: ExecutionContext, doc: Document, errorLog: unknown[][], failureLabel: string ): void {
	t.is( doc.querySelector( '.air-state' )?.textContent, 'Off air', 'the ' + failureLabel + ' must replace the live text with the off-air default' );
	t.is( doc.querySelector( '.lamp' )?.getAttribute( 'class' ), 'lamp', 'the ' + failureLabel + ' must turn the lamp off' );
	t.is( doc.querySelector( '.listener-count' )?.textContent, '0', 'the ' + failureLabel + ' must reset the listener display to the default' );
	t.true( !doc.querySelector( 'progress' ), 'the ' + failureLabel + ' must hide the ready progress again' );
	t.false( segValues( doc ).includes( 'Band A' ), 'the ' + failureLabel + ' must clear the stale band name' );
	t.false( segValues( doc ).includes( 'Rain Song' ), 'the ' + failureLabel + ' must clear the stale song title' );
	t.is( errorLog.length, 1, 'the ' + failureLabel + ' must be handled by the catch path and logged exactly once' );
	t.is( renderCounter.count, 1, 'the ' + failureLabel + ' must render the recovered view exactly once' );
}

function testFailedPollReplacesLiveDisplay( id: string, title: string, failureMode: StatusFailureMode ): void {
	test.serial( title, async ( t: ExecutionContext ) => {
		const savedGlobals: BrowserGlobals = captureGlobals();
		const savedConsoleError: typeof console.error = console.error;
		const errorLog: unknown[][] = [];
		const failureLabel: string = 'string' === typeof failureMode ? failureMode : 'numeric-' + failureMode.field;
		console.error = ( ...args: unknown[] ): void => {
			errorLog.push( args );
		};
		try {
			const boot: BootResult = await bootPanel( id, failureMode );
			const doc: Document = boot.dom.window.document;

			t.is( doc.querySelector( '.air-state' )?.textContent, 'Live', 'the boot poll must render the live air state first' );
			t.is( doc.querySelector( '.lamp' )?.getAttribute( 'class' ), 'lamp on', 'the boot poll must light the lamp' );
			t.is( doc.querySelector( '.listener-count' )?.textContent, '2', 'the boot poll must render the live listener count' );
			t.true( segValues( doc ).includes( 'Band A' ), 'the boot poll must render the live band name' );
			t.true( segValues( doc ).includes( 'Rain Song' ), 'the boot poll must render the live song title' );

			const resetAllBtn: Nullable<HTMLButtonElement> = doc.querySelector( '[data-action="resetAll"]' ) as Nullable<HTMLButtonElement>;
			t.truthy( resetAllBtn, 'the reset-all button must render' );
			if( resetAllBtn ) {
				resetAll( doc, resetAllBtn );
			}
			await settle();

			t.true( boot.fetchLog.some( ( call: FetchCall ): boolean => call.url.endsWith( '/api/reset' ) && 'POST' === call.method ), 'the confirmed reset must post its mutation' );
			const statusPolls: number = boot.fetchLog.filter( ( call: FetchCall ): boolean => call.url.endsWith( '/api/status' ) ).length;
			t.true( 2 <= statusPolls, 'a second status poll must have run after the reset' );
			assertFailedPollDefaults( t, doc, errorLog, failureLabel + ' status failure' );
		} finally {
			console.error = savedConsoleError;
			restoreGlobals( savedGlobals );
		}
	} );
}

testFailedPollReplacesLiveDisplay( 'status-poll-reject', 'a rejected status fetch replaces the live display with the off-air defaults', 'reject' );
testFailedPollReplacesLiveDisplay( 'status-poll-malformed', 'a malformed 200 status body replaces the live display with the off-air defaults', 'malformed' );
testFailedPollReplacesLiveDisplay( 'status-poll-empty', 'a schema-invalid 200 status body replaces the live display with the off-air defaults', 'empty' );
testFailedPollReplacesLiveDisplay( 'status-poll-invalid-current', 'a 200 status body with a partial nested current replaces the live display with the off-air defaults', 'invalid-current' );
testFailedPollReplacesLiveDisplay( 'status-poll-invalid-count', 'a 200 status body with a count slot missing required fields replaces the live display with the off-air defaults', 'invalid-count' );
testFailedPollReplacesLiveDisplay( 'status-poll-invalid-text-error', 'a 200 status body with a text error lacking its reason replaces the live display with the off-air defaults', 'invalid-text-error' );
for( const numericCase of numericInvalidCases ) {
	testFailedPollReplacesLiveDisplay( 'status-poll-invalid-' + numericCase.field, numericCase.title, numericCase );
}

// Two overlapping polls: a slow successful poll A started by the first
// reset, then a failed poll B started by the second reset. B settles first
// and owns the view; when A later resolves with the stale live payload it
// must be ignored entirely — no status application, no plays refresh, no
// failure log and no render.
test.serial( 'a stale slow successful poll must not override a newer failed poll', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	const savedConsoleError: typeof console.error = console.error;
	const errorLog: unknown[][] = [];
	console.error = ( ...args: unknown[] ): void => {
		errorLog.push( args );
	};
	try {
		let releasePollA: Undefinedable<() => void>;
		const pollAGate: Promise<void> = new Promise<void>( ( resolve: () => void ): void => {
			releasePollA = resolve;
		} );
		let statusCalls: number = 0;
		const racingFetch: typeof globalThis.fetch = async ( input: RequestInfo | URL, _init?: RequestInit ): Promise<Response> => {
			const url: string = 'string' === typeof input ? input : input.toString();
			let returnValue: Response;
			if( url.endsWith( '/api/config' ) ) {
				returnValue = new Response( JSON.stringify( configPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
			} else if( url.endsWith( '/api/reset' ) ) {
				returnValue = new Response( '{}', { status: 200, headers: { 'Content-Type': 'application/json' } } );
			} else if( url.endsWith( '/api/status' ) ) {
				statusCalls++;
				if( 2 === statusCalls ) {
					// Poll A: started by the first reset, held slow, then
					// resolved successfully after poll B already failed.
					await pollAGate;
					returnValue = new Response( JSON.stringify( statusPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
				} else if( 2 < statusCalls ) {
					// Poll B: started later, fails immediately.
					throw new Error( 'status fetch rejected' );
				} else {
					returnValue = new Response( JSON.stringify( statusPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
				}
			} else {
				returnValue = new Response( '{}', { status: 404 } );
			}
			return returnValue;
		};
		const boot: BootResult = await bootPanel( 'status-poll-stale-race', '500', racingFetch );
		const doc: Document = boot.dom.window.document;

		t.is( doc.querySelector( '.air-state' )?.textContent, 'Live', 'the boot poll must render the live air state first' );
		t.true( segValues( doc ).includes( 'Band A' ), 'the boot poll must render the live band name' );

		const resetAllBtn: Nullable<HTMLButtonElement> = doc.querySelector( '[data-action="resetAll"]' ) as Nullable<HTMLButtonElement>;
		t.truthy( resetAllBtn, 'the reset-all button must render' );
		if( resetAllBtn ) {
			resetAll( doc, resetAllBtn );
		}
		await settle();
		t.is( statusCalls, 2, 'the first reset must have started the slow poll A' );

		if( resetAllBtn ) {
			resetAll( doc, resetAllBtn );
		}
		await settle();
		t.is( statusCalls, 3, 'the second reset must have started the failed poll B' );

		// Poll B's failed application ran _refreshPlays with the off-air
		// defaults: the count-derived song index must reflect that state.
		t.is( doc.querySelector( '.song-index' )?.textContent, '1', 'the failed poll B must install its derived off-air play index' );

		// Poll B already failed and applied while A is still in flight; now
		// the stale A resolves with the old live payload.
		( releasePollA as Undefinedable<() => void> )?.();
		await settle();

		// The count-derived state must still be poll B's: a stale settle
		// may neither run _refreshPlays nor shift the song index off it.
		t.is( doc.querySelector( '.song-index' )?.textContent, '1', 'the stale poll A must not refresh the play index from its stale payload' );
		t.is( doc.querySelector( '.air-state' )?.textContent, 'Off air', 'the stale poll A must not resurrect the live air state' );
		t.is( doc.querySelector( '.lamp' )?.getAttribute( 'class' ), 'lamp', 'the stale poll A must not light the lamp again' );
		t.is( doc.querySelector( '.listener-count' )?.textContent, '0', 'the stale poll A must not restore the live listener count' );
		t.true( !doc.querySelector( 'progress' ), 'the stale poll A must not reveal the ready progress again' );
		t.false( segValues( doc ).includes( 'Band A' ), 'the stale poll A must not restore the band name' );
		t.false( segValues( doc ).includes( 'Rain Song' ), 'the stale poll A must not restore the song title' );
		t.is( errorLog.length, 1, 'only the winning failed poll may log its failure' );
		t.is( renderCounter.count, 1, 'only the winning failed poll may render' );
	} finally {
		console.error = savedConsoleError;
		restoreGlobals( savedGlobals );
	}
} );

// The inverse race: a slow poll A that will reject is still in flight when a
// later poll B delivers a fresh live payload and settles first. B owns the
// view; when A finally rejects, the sequence gate must swallow it whole —
// no off-air defaults, no plays refresh, no failure log and no render may
// disturb B's live status, metadata or count-derived state.
test.serial( 'a stale rejected poll must not disturb a newer successful poll live state', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	const savedConsoleError: typeof console.error = console.error;
	const errorLog: unknown[][] = [];
	console.error = ( ...args: unknown[] ): void => {
		errorLog.push( args );
	};
	try {
		let releasePollA: Undefinedable<() => void>;
		const pollAGate: Promise<void> = new Promise<void>( ( resolve: () => void ): void => {
			releasePollA = resolve;
		} );
		const freshLivePayload: PanelStatusPayload = {
			...statusPayload,
			listeners: 7,
			current: { bandKey: 'abc', themeKey: 'rain', bandName: 'Band B', title: 'New Song', index: 0, position: 0 },
			totalPlays: 9,
			counts: [
				{ bandKey: 'abc', style: 'dark pop', name: 'Band A', language: 'en', slots: [ { name: 'rain', plays: 8, enabled: true, live: true, next: false, nextForced: false } ] }
			]
		};
		let statusCalls: number = 0;
		const racingFetch: typeof globalThis.fetch = async ( input: RequestInfo | URL, _init?: RequestInit ): Promise<Response> => {
			const url: string = 'string' === typeof input ? input : input.toString();
			let returnValue: Response;
			if( url.endsWith( '/api/config' ) ) {
				returnValue = new Response( JSON.stringify( configPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
			} else if( url.endsWith( '/api/reset' ) ) {
				returnValue = new Response( '{}', { status: 200, headers: { 'Content-Type': 'application/json' } } );
			} else if( url.endsWith( '/api/status' ) ) {
				statusCalls++;
				if( 2 === statusCalls ) {
					// Poll A: started by the first reset, held slow, and
					// rejected only after poll B already applied.
					await pollAGate;
					throw new Error( 'status fetch rejected' );
				} else if( 2 < statusCalls ) {
					// Poll B: started later, delivers a fresh live payload.
					returnValue = new Response( JSON.stringify( freshLivePayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
				} else {
					returnValue = new Response( JSON.stringify( statusPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
				}
			} else {
				returnValue = new Response( '{}', { status: 404 } );
			}
			return returnValue;
		};
		const boot: BootResult = await bootPanel( 'status-poll-inverse-race', '500', racingFetch );
		const doc: Document = boot.dom.window.document;

		t.is( doc.querySelector( '.air-state' )?.textContent, 'Live', 'the boot poll must render the live air state first' );

		const resetAllBtn: Nullable<HTMLButtonElement> = doc.querySelector( '[data-action="resetAll"]' ) as Nullable<HTMLButtonElement>;
		t.truthy( resetAllBtn, 'the reset-all button must render' );
		if( resetAllBtn ) {
			resetAll( doc, resetAllBtn );
		}
		await settle();
		t.is( statusCalls, 2, 'the first reset must have started the slow rejecting poll A' );

		if( resetAllBtn ) {
			resetAll( doc, resetAllBtn );
		}
		await settle();
		t.is( statusCalls, 3, 'the second reset must have started the successful poll B' );

		// Poll B already applied its fresh live state while A is in flight.
		t.is( doc.querySelector( '.listener-count' )?.textContent, '7', 'poll B must render its live listener count' );
		t.true( segValues( doc ).includes( 'Band B' ), 'poll B must render its live band name' );
		t.true( segValues( doc ).includes( 'New Song' ), 'poll B must render its live song title' );
		t.is( doc.querySelector( '.song-index' )?.textContent, '9', 'poll B must refresh the count-derived play index' );
		const rendersAfterB: number = renderCounter.count;
		t.is( errorLog.length, 0, 'no poll may have logged a failure yet' );

		// Now the stale poll A rejects; the sequence gate must suppress it.
		( releasePollA as Undefinedable<() => void> )?.();
		await settle();

		// The count-derived state must still be poll B's: a stale settle
		// may neither run _refreshPlays nor shift the song index off it.
		t.is( doc.querySelector( '.song-index' )?.textContent, '9', 'the stale rejected poll A must not refresh the play index from its failed fetch' );
		t.is( doc.querySelector( '.air-state' )?.textContent, 'Live', 'the stale rejected poll A must not replace the live state with the off-air defaults' );
		t.is( doc.querySelector( '.lamp' )?.getAttribute( 'class' ), 'lamp on', 'the stale rejected poll A must not turn the lamp off' );
		t.is( doc.querySelector( '.listener-count' )?.textContent, '7', 'the stale rejected poll A must not disturb the live listener count' );
		t.true( segValues( doc ).includes( 'Band B' ), 'the stale rejected poll A must not clear the live band name' );
		t.true( segValues( doc ).includes( 'New Song' ), 'the stale rejected poll A must not clear the live song title' );
		t.is( statusCalls, 3, 'the stale rejected poll A must not trigger any additional status fetch' );
		t.is( errorLog.length, 0, 'the stale rejected poll A must not log its failure' );
		t.is( renderCounter.count, rendersAfterB, 'the stale rejected poll A must not render' );
	} finally {
		console.error = savedConsoleError;
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'a status payload of all-zero counts stays live and keeps the zero display values', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const boot: BootResult = await bootPanel( 'status-poll-zero', 'zero' );
		const doc: Document = boot.dom.window.document;

		t.is( doc.querySelector( '.air-state' )?.textContent, 'Live', 'the all-zero status must render as live' );
		t.is( doc.querySelector( '.lamp' )?.getAttribute( 'class' ), 'lamp on', 'the all-zero status must light the lamp' );
		t.is( doc.querySelector( '.listener-count' )?.textContent, '0', 'the all-zero status must keep the zero listener count' );
		t.true( segValues( doc ).includes( 'Band A' ), 'the all-zero status must keep the band name' );
		t.true( segValues( doc ).includes( 'Rain Song' ), 'the all-zero status must keep the song title' );

		const resetAllBtn: Nullable<HTMLButtonElement> = doc.querySelector( '[data-action="resetAll"]' ) as Nullable<HTMLButtonElement>;
		t.truthy( resetAllBtn, 'the reset-all button must render' );
		if( resetAllBtn ) {
			resetAll( doc, resetAllBtn );
		}
		await settle();

		const statusPolls: number = boot.fetchLog.filter( ( call: FetchCall ): boolean => call.url.endsWith( '/api/status' ) ).length;
		t.true( 2 <= statusPolls, 'a second status poll must have run after the reset' );
		t.is( doc.querySelector( '.air-state' )?.textContent, 'Live', 'the second all-zero status must stay live' );
		t.is( doc.querySelector( '.listener-count' )?.textContent, '0', 'the second all-zero status must keep the zero listener count' );
		t.is( renderCounter.count, 1, 'the accepted all-zero poll must render exactly once' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );
