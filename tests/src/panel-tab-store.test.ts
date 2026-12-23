import test from 'ava';
import type { ExecutionContext } from 'ava';
import { JSDOM } from 'jsdom';
import type Myopie from '@stefanobalocco/myopie.js';
import type { Nullable } from '#frontend/types.js';
import { activePanelTabId } from '#frontend/panel-nav.js';
import { settle } from './fixtures.js';

// The activeTab store value is untrusted at every read: a shared runtime
// narrowing path must validate it against panelTabIds, fall back to the
// canonical first tab when it is invalid or missing, and restore that
// canonical tab in the store before any tab/panel behavior depends on it.
// The behavior coverage below injects an invalid store tab ID into the
// booted app and proves exactly one valid tab/panel stays selected/visible
// while keyboard and click activation keep working.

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

const fetchStub: typeof fetch = async ( input: RequestInfo | URL, _init?: RequestInit ): Promise<Response> => {
	const url: string = 'string' === typeof input ? input : input.toString();
	if( url.endsWith( '/api/config' ) ) {
		return new Response( JSON.stringify( configPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
	}
	if( url.endsWith( '/api/status' ) ) {
		return new Response( JSON.stringify( statusPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
	}
	return new Response( '{}', { status: 404 } );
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

function installDom(): JSDOM {
	const dom: JSDOM = new JSDOM( '<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' } );
	globalThis.window = dom.window as unknown as Window & typeof globalThis;
	globalThis.document = dom.window.document;
	globalThis.Node = dom.window.Node;
	globalThis.HTMLElement = dom.window.HTMLElement;
	globalThis.Element = dom.window.Element;
	globalThis.location = dom.window.location;
	Object.defineProperty( globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true } );
	globalThis.fetch = fetchStub;
	globalThis.setInterval = intervalStub;
	return dom;
}

async function retargetMyopieDocument( dom: JSDOM ): Promise<void> {
	const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
	( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
}

function selectedTabIds( doc: Document ): string[] {
	return Array.from( doc.querySelectorAll( '[role="tab"][aria-selected="true"]' ) ).map( ( tab: Element ): string => tab.getAttribute( 'data-tab' ) ?? '' );
}

function visiblePanelIds( doc: Document ): string[] {
	return Array.from( doc.querySelectorAll( 'section[data-panel]' ) )
		.filter( ( panel: Element ): boolean => {
			const cls: string = panel.getAttribute( 'class' ) ?? '';
			return -1 === cls.split( ' ' ).indexOf( 'hidden' );
		} )
		.map( ( panel: Element ): string => panel.getAttribute( 'data-panel' ) ?? '' );
}

test.serial( 'activePanelTabId passes a valid stored tab and restores the canonical first tab otherwise', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const dom: JSDOM = installDom();
		await retargetMyopieDocument( dom );
		const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
		const store: Myopie = new MyopieClass( '#absent', (): string => '' );

		store.set( 'activeTab', 'bands', false );
		t.is( activePanelTabId( store ), 'bands', 'a valid stored tab id must pass through unchanged' );
		t.is( store.get( 'activeTab' ), 'bands', 'a valid stored tab id must stay in the store' );

		store.set( 'activeTab', 'bogus-tab', false );
		t.is( activePanelTabId( store ), 'themes', 'an invalid stored tab id must narrow to the canonical first tab' );
		t.is( store.get( 'activeTab' ), 'themes', 'the canonical first tab must be restored in the store' );

		store.set( 'activeTab', 42, false );
		t.is( activePanelTabId( store ), 'themes', 'a non-string stored value must narrow to the canonical first tab' );
		t.is( store.get( 'activeTab' ), 'themes', 'the canonical first tab must be restored over a non-string value' );

		store.del( 'activeTab', false );
		t.is( activePanelTabId( store ), 'themes', 'a missing store value must narrow to the canonical first tab' );
		t.is( store.get( 'activeTab' ), 'themes', 'the missing value must be restored in the store' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'an invalid injected store tab id keeps exactly one tab selected with working keyboard and click activation', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
	const setOriginal: ( this: Myopie, path: string, value: unknown, render?: boolean ) => boolean = MyopieClass.prototype.set;
	let store: Nullable<Myopie> = null;
	// The app keeps its store private, so the first set call during boot
	// captures the live instance; the prototype is restored immediately.
	MyopieClass.prototype.set = function( this: Myopie, path: string, value: unknown, render?: boolean ): boolean {
		if( !store ) {
			store = this;
			MyopieClass.prototype.set = setOriginal;
		}
		return setOriginal.call( this, path, value, render );
	};
	try {
		const dom: JSDOM = installDom();
		( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
		const appSpecifier: string = '#frontend/app.js?panel-tab-store';
		await import( appSpecifier );
		await settle();
		const doc: Document = dom.window.document;
		t.truthy( store, 'the booted app must hand its live store to the captured set call' );
		if( !store ) {
			t.fail( 'the app store must be captured to inject the invalid tab id' );
		} else {
			const liveStore: Myopie = store;
			t.deepEqual( selectedTabIds( doc ), [ 'themes' ], 'the boot must select exactly the canonical themes tab' );
			t.deepEqual( visiblePanelIds( doc ), [ 'themes' ], 'the boot must show exactly the themes panel' );

			liveStore.set( 'activeTab', 'bogus-tab', false );
			t.is( liveStore.get( 'activeTab' ), 'bogus-tab', 'the invalid tab id must be injected into the store' );

			const themesTab: Element | null = doc.querySelector( '#tab-themes' );
			t.truthy( themesTab, 'the themes tab control must render' );
			( themesTab as HTMLElement ).dispatchEvent( new dom.window.KeyboardEvent( 'keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true } ) );
			await settle();

			t.deepEqual( selectedTabIds( doc ), [ 'stream' ], 'the guarded read must restore the canonical first tab so ArrowLeft wraps from themes to stream' );
			t.deepEqual( visiblePanelIds( doc ), [ 'stream' ], 'exactly one valid panel must be visible after the keyboard activation' );
			t.is( liveStore.get( 'activeTab' ), 'stream', 'the store must hold the activated valid tab id' );
			t.is( doc.activeElement?.getAttribute( 'data-tab' ), 'stream', 'the keyboard activation must move focus to the stream tab' );

			const bandsTab: Element | null = doc.querySelector( '#tab-bands' );
			t.truthy( bandsTab, 'the bands tab control must render' );
			( bandsTab as HTMLElement ).click();
			await settle();

			t.deepEqual( selectedTabIds( doc ), [ 'bands' ], 'click activation must keep working after the invalid store value' );
			t.deepEqual( visiblePanelIds( doc ), [ 'bands' ], 'exactly one valid panel must be visible after the click activation' );
			t.is( liveStore.get( 'activeTab' ), 'bands', 'the store must hold the clicked valid tab id' );
		}
	} finally {
		MyopieClass.prototype.set = setOriginal;
		restoreGlobals( savedGlobals );
	}
} );
