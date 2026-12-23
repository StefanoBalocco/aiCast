import test from 'ava';
import type { ExecutionContext } from 'ava';
import { JSDOM } from 'jsdom';
import type Myopie from '@stefanobalocco/myopie.js';
import type { Nullable } from '#frontend/types.js';
import { recordTimers, settle, stubPopover } from './fixtures.js';
import type { PopoverStub } from './fixtures.js';

// Removing a band and resetting counters ask inside the page: the action runs
// on the answer, and Cancel leaves the panel and the server as they are.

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

const statusPayload: Record<string, unknown> = {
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

interface FetchCall {
	url: string;
	method: string;
	body: Nullable<string>;
}

const instrumentalConfigPayload: Record<string, unknown> = {
	...configPayload,
	themes: [ { band: 'abc', prompt: '', enabled: true } ]
};

// Boot always issues one status poll and one config load before any user
// action; every accepted reset flow then adds its mutation and one refresh.
const bootRequests: FetchCall[] = [
	{ url: '/api/status', method: 'GET', body: null },
	{ url: '/api/config', method: 'GET', body: null }
];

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
	fetchLog: FetchCall[];
	popover: PopoverStub;
}

async function bootPanel( query: string, config: Record<string, unknown> ): Promise<BootResult> {
	const dom: JSDOM = new JSDOM( '<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' } );
	globalThis.window = dom.window as unknown as Window & typeof globalThis;
	globalThis.document = dom.window.document;
	globalThis.Node = dom.window.Node;
	globalThis.HTMLElement = dom.window.HTMLElement;
	globalThis.Element = dom.window.Element;
	globalThis.location = dom.window.location;
	Object.defineProperty( globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true } );
	globalThis.setInterval = intervalStub;

	const fetchLog: FetchCall[] = [];
	const popover: PopoverStub = stubPopover( globalThis.window );
	globalThis.fetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
		const url: string = 'string' === typeof input ? input : input.toString();
		const body: Nullable<string> = 'string' === typeof init?.body ? init.body : null;
		fetchLog.push( { url: url, method: init?.method ?? 'GET', body: body } );
		let returnValue: Response;
		if( url.endsWith( '/api/config' ) ) {
			returnValue = new Response( JSON.stringify( config ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( url.endsWith( '/api/status' ) ) {
			returnValue = new Response( JSON.stringify( statusPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( url.endsWith( '/api/reset' ) || url.endsWith( '/api/totalplays/reset' ) ) {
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

	return { dom: dom, fetchLog: fetchLog, popover: popover };
}

interface QuestionCase {
	name: string;
	action: string;
	config: Record<string, unknown>;
	text: string;
	answer: string;
	// What the answer sends after the two requests of the boot.
	sent: FetchCall[];
	// Band cards and theme rows left by the answer.
	left: [ number, number ];
}

const poll: FetchCall = { url: '/api/status', method: 'GET', body: null };

const cases: QuestionCase[] = [
	{
		name: 'removeBand',
		action: 'removeBand',
		config: configPayload,
		text: 'Remove this band and all its themes?',
		answer: 'Remove',
		sent: [],
		left: [ 0, 0 ]
	},
	{
		name: 'resetTheme',
		action: 'resetTheme',
		config: configPayload,
		text: 'Reset play counter for "rain"?',
		answer: 'Reset',
		sent: [ { url: '/api/reset', method: 'POST', body: '{"band":"abc","theme":"rain"}' }, poll ],
		left: [ 1, 1 ]
	},
	{
		name: 'resetTheme instrumental',
		action: 'resetTheme',
		config: instrumentalConfigPayload,
		text: 'Reset play counter for "[instrumental]"?',
		answer: 'Reset',
		sent: [ { url: '/api/reset', method: 'POST', body: '{"band":"abc","theme":""}' }, poll ],
		left: [ 1, 1 ]
	},
	{
		name: 'resetAll',
		action: 'resetAll',
		config: configPayload,
		text: 'Reset all play counters?',
		answer: 'Reset',
		sent: [ { url: '/api/reset', method: 'POST', body: '{}' }, poll ],
		left: [ 1, 1 ]
	},
	{
		name: 'resetTotalPlays',
		action: 'resetTotalPlays',
		config: configPayload,
		text: 'Reset songs played counter?',
		answer: 'Reset',
		sent: [ { url: '/api/totalplays/reset', method: 'POST', body: '{}' }, poll ],
		left: [ 1, 1 ]
	}
];

async function press( dom: JSDOM, selector: string ): Promise<HTMLElement> {
	const returnValue: HTMLElement = dom.window.document.querySelector( selector ) as HTMLElement;
	returnValue.click();
	await settle();
	return returnValue;
}

function content( dom: JSDOM, selector: string ): Nullable<string> | undefined {
	return dom.window.document.querySelector( selector )?.textContent;
}

function rows( dom: JSDOM ): [ number, number ] {
	return [ dom.window.document.querySelectorAll( '[data-collection="bands"] [data-idx]' ).length, dom.window.document.querySelectorAll( '[data-collection="themes"] [data-idx]' ).length ];
}

for( const entry of cases ) {
	test.serial( entry.name + ' asks beside its button and runs on the answer alone', async ( t: ExecutionContext ) => {
		const savedGlobals: BrowserGlobals = captureGlobals();
		try {
			const boot: BootResult = await bootPanel( 'question-' + encodeURIComponent( entry.name ), entry.config );
			const question: Nullable<HTMLElement> = boot.dom.window.document.querySelector( '#question' ) as Nullable<HTMLElement>;
			const button: HTMLElement = await press( boot.dom, `[data-action="${ entry.action }"]` );

			t.truthy( question, 'the question element must render' );
			t.is( boot.popover.shown, question, 'the question must be open' );
			t.is( boot.popover.source, button, 'the question must be anchored to the pressed button' );
			t.is( content( boot.dom, '#question-text' ), entry.text );
			t.is( content( boot.dom, '[data-action="answerYes"]' ), entry.answer );
			t.deepEqual( boot.fetchLog, bootRequests, 'an open question must send nothing' );
			t.deepEqual( rows( boot.dom ), [ 1, 1 ], 'an open question must remove nothing' );

			await press( boot.dom, '#question [popovertargetaction="hide"]' );

			t.is( boot.popover.shown, null, 'Cancel must close the question' );
			t.deepEqual( boot.fetchLog, bootRequests, 'Cancel must send nothing' );
			t.deepEqual( rows( boot.dom ), [ 1, 1 ], 'Cancel must remove nothing' );

			await press( boot.dom, `[data-action="${ entry.action }"]` );
			await press( boot.dom, '[data-action="answerYes"]' );

			t.is( boot.popover.shown, null, 'the answer must close the question' );
			t.deepEqual( boot.fetchLog, [ ...bootRequests, ...entry.sent ] );
			t.deepEqual( rows( boot.dom ), entry.left );
			t.is( boot.dom.window.document.querySelector( '#tab-bands' )?.classList.contains( 'unsaved' ), 0 === entry.left[ 0 ], 'a removal must mark its tab' );
		} finally {
			restoreGlobals( savedGlobals );
		}
	} );
}

test.serial( 'a second question replaces the first one', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const boot: BootResult = await bootPanel( 'question-replaced', configPayload );
		await press( boot.dom, '[data-action="removeBand"]' );
		const second: HTMLElement = await press( boot.dom, '[data-action="resetTotalPlays"]' );

		t.is( boot.popover.source, second, 'the question must move to the second button' );
		t.is( content( boot.dom, '#question-text' ), 'Reset songs played counter?' );

		await press( boot.dom, '[data-action="answerYes"]' );

		t.deepEqual( boot.fetchLog, [ ...bootRequests, { url: '/api/totalplays/reset', method: 'POST', body: '{}' }, poll ] );
		t.deepEqual( rows( boot.dom ), [ 1, 1 ], 'the first action must stay unrun' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'an open question stays in place while the copy feedback appears', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	const stopTimers: () => void = recordTimers();
	try {
		const boot: BootResult = await bootPanel( 'question-feedback', configPayload );
		await press( boot.dom, '[data-action="resetAll"]' );
		const question: Node = boot.dom.window.document.querySelector( '#question' ) as Node;
		const removed: Node[] = [];
		new boot.dom.window.MutationObserver( ( records: MutationRecord[] ): void => {
			removed.push( ...records.flatMap( ( record: MutationRecord ): Node[] => Array.from( record.removedNodes ) ) );
		} ).observe( boot.dom.window.document.body, { childList: true, subtree: true } );

		await press( boot.dom, '[data-action="copyStream"]' );

		t.truthy( content( boot.dom, '.copy-feedback' ), 'the feedback must show' );
		// A browser closes a popover whose node leaves the page
		t.false( removed.includes( question ), 'the question must stay in the page' );
	} finally {
		// The feedback goes away on a timer
		stopTimers();
		restoreGlobals( savedGlobals );
	}
} );
