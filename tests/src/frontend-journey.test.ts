import test from 'ava';
import type { ExecutionContext } from 'ava';
import { JSDOM } from 'jsdom';
import type Myopie from '@stefanobalocco/myopie.js';
import type { Nullable, Undefinedable } from '#frontend/types.js';
import type { PanelRendererData } from '#frontend/panel';
import { settle } from './fixtures.js';

// Raw shapes served by /api/status and the normalized display model, mirrored
// locally as typed fixture literals: the app keeps its status normalizer
// private and boots Myopie/DOM at module load, so tests cannot import it.
interface PanelStatusCurrent {
	bandKey: string;
	themeKey: string;
	bandName: string;
	title: string;
	index: number;
	position: number;
}

interface PanelStatusCount {
	bandKey: string;
	style: string;
	name: string;
	language?: string;
	slots: Record<string, unknown>[];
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

interface PanelStatusView {
	readyVisible: boolean;
	onAir: boolean;
	lampClass: string;
	airStateClass: string;
	airStateText: string;
	listeners: number;
	readyCount: number;
	totalPlays: number;
	generating: boolean;
	bandName: string;
	title: string;
	index: string;
	textApi: string;
	textErrors: { service: string; reason: string }[];
	themeErrors: { band: string; themeKey: string; reason: string }[];
	audioError?: string;
	textService?: string;
	counts: PanelStatusCount[];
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

// Display literals exactly as the app's private normalizer derives them: the
// absent status normalizes to the off-air defaults; the polled status above
// maps to the live lamp classes and text with the index-0 dash.
const offAirView: PanelStatusView = {
	readyVisible: false,
	onAir: false,
	lampClass: 'lamp',
	airStateClass: 'air-state',
	airStateText: 'Off air',
	listeners: 0,
	readyCount: 0,
	totalPlays: 0,
	generating: false,
	bandName: '—',
	title: '—',
	index: '—',
	textApi: 'auto',
	textErrors: [],
	themeErrors: [],
	counts: []
};

const liveView: PanelStatusView = {
	readyVisible: true,
	onAir: true,
	lampClass: 'lamp on',
	airStateClass: 'air-state on',
	airStateText: 'Live',
	listeners: 2,
	readyCount: 3,
	totalPlays: 5,
	generating: false,
	bandName: 'Band A',
	title: 'Rain Song',
	index: '—',
	textApi: 'chat',
	textErrors: [],
	themeErrors: [],
	counts: statusPayload.counts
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

function panelData( status: PanelStatusView, overrides: Record<string, unknown> = {} ): PanelRendererData {
	return {
		status: status,
		errors: [],
		streamUrl: 'http://localhost:8008/stream',
		streamHost: '',
		streamPort: '',
		activeTab: 'bands',
		tabs: [
			{ id: 'tab-themes', tab: 'themes', controls: 'panel-themes', label: 'Themes', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
			{ id: 'tab-bands', tab: 'bands', controls: 'panel-bands', label: 'Bands', ariaSelected: 'true', tabIndex: '0', panelClass: 'tab-panel' },
			{ id: 'tab-endpoints', tab: 'endpoints', controls: 'panel-endpoints', label: 'Endpoints', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
			{ id: 'tab-generation', tab: 'generation', controls: 'panel-generation', label: 'Generation', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
			{ id: 'tab-stream', tab: 'stream', controls: 'panel-stream', label: 'Stream Listener', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' }
		],
		textService: -1,
		textView: { serviceOptions: [], serviceDisabled: true, modelPath: '', levelPath: '', modelOptions: [], modelDisabled: true, levelDefault: { value: '', label: '', selected: true }, levelOptions: [], levelDisabled: true, levelNote: '', cards: [] },
		models: [],
		modelsLoading: false,
		modelsError: '',
		savingBands: false,
		savingThemes: false,
		savingEndpoints: false,
		savingGeneration: false,
		savingStream: false,
		savingBandsAria: 'false',
		savingThemesAria: 'false',
		savingEndpointsAria: 'false',
		savingGenerationAria: 'false',
		savingStreamAria: 'false',
		copyFeedback: '',
		...overrides
	};
}

test( 'panel renderer emits the status strip and five tab controls', async ( t ) => {
	const rendererModule: typeof import( '#frontend/panel' ) = await import( '#frontend/panel' );
	const render: ( data: PanelRendererData ) => string = rendererModule.default;
	const html: string = render( panelData( offAirView ) );
	t.true( html.includes( 'status-strip' ), 'status strip must be present' );
	for( const tab of [ 'themes', 'bands', 'endpoints', 'generation', 'stream' ] as string[] ) {
		t.true( html.includes( `data-tab="${ tab }"` ), `tab control "${ tab }" must be present` );
	}
} );

test( 'panel renderer shows the off-air defaults for the absent status', async ( t ) => {
	const rendererModule: typeof import( '#frontend/panel' ) = await import( '#frontend/panel' );
	const html: string = rendererModule.default( panelData( offAirView ) );
	t.true( html.includes( 'Off air' ), 'the air state must read Off air before any poll' );
	t.true( html.includes( 'class="lamp"' ), 'the lamp must be off without an on modifier' );
	t.true( html.includes( '<span class="listener-count">0</span>' ), 'listeners must render numeric zero' );
	t.true( html.includes( '<span class="seg-value">0</span>' ), 'total plays must render numeric zero' );
	t.false( html.includes( 'Songs ready' ), 'the ready progress must stay hidden while no status arrived' );
	t.false( /aria-busy(?!=")/.test( html ), 'no bare aria-busy attribute may be emitted' );
} );

test( 'panel renderer shows the live lamp, the Live text, and the ready progress', async ( t ) => {
	const rendererModule: typeof import( '#frontend/panel' ) = await import( '#frontend/panel' );
	const html: string = rendererModule.default( panelData( liveView ) );
	t.true( html.includes( 'class="lamp on"' ), 'the on-air lamp must carry the on modifier' );
	t.true( html.includes( 'class="air-state on"' ), 'the air state must carry the on modifier' );
	t.true( html.includes( '>Live</span>' ), 'the air state must read Live' );
	t.true( html.includes( 'Songs ready' ), 'the ready progress must be revealed by a real status' );
	t.true( html.includes( '<span class="listener-count">2</span>' ), 'listeners must render the polled value' );
} );

test( 'panel renderer renders complete aria-busy values and the saving state', async ( t ) => {
	const rendererModule: typeof import( '#frontend/panel' ) = await import( '#frontend/panel' );
	const idleHtml: string = rendererModule.default( panelData( offAirView, { config: configPayload } ) );
	t.is( ( idleHtml.match( /aria-busy="false"/g ) ?? [] ).length, 5, 'every section body must render an explicit aria-busy="false"' );
	t.false( /aria-busy(?!=")/.test( idleHtml ), 'no bare aria-busy attribute may be emitted' );

	const savingHtml: string = rendererModule.default( panelData( offAirView, {
		config: configPayload,
		savingBands: true,
		savingBandsAria: 'true'
	} ) );
	t.is( ( savingHtml.match( /aria-busy="true"/g ) ?? [] ).length, 1, 'exactly the saving section must render aria-busy="true"' );
	const sectionBodyTags: string[] = savingHtml.match( /<div class="section-body[^>]*>/g ) ?? [];
	t.is( sectionBodyTags.length, 5, 'every configured section body must render' );
	t.true( sectionBodyTags.some( ( tag: string ): boolean => tag.includes( 'inert' ) && tag.includes( 'aria-busy="true"' ) ), 'the saving section body must pair inert with aria-busy="true"' );
} );

test( 'panel renderer renders the precomputed band card classes', async ( t ) => {
	const rendererModule: typeof import( '#frontend/panel' ) = await import( '#frontend/panel' );
	const decoratedBands: Record<string, unknown>[] = [
		{ bandKey: 'abc', name: 'Band A', style: 'dark pop', description: 'desc', language: 'en', isNew: false, cardClass: 'band-card', moveUpDisabled: true, moveDownDisabled: true },
		{ name: '', style: '', description: '', isNew: true, cardClass: 'band-card band-new', moveUpDisabled: false, moveDownDisabled: false }
	];
	const html: string = rendererModule.default( panelData( offAirView, { config: { ...configPayload, bands: decoratedBands } } ) );
	t.true( html.includes( 'band-card band-new' ), 'a new band must render the band-new modifier' );
	t.true( /data-idx="0"[^>]*class="band-card"/.test( html ) || /class="band-card" data-idx="0"/.test( html ), 'a saved band must render the plain card class' );
} );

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

async function bootPanel( query: string, fetchOverride: typeof fetch ): Promise<BootResult> {
	const dom: JSDOM = new JSDOM( '<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' } );
	globalThis.window = dom.window as unknown as Window & typeof globalThis;
	globalThis.document = dom.window.document;
	globalThis.Node = dom.window.Node;
	globalThis.HTMLElement = dom.window.HTMLElement;
	globalThis.Element = dom.window.Element;
	globalThis.location = dom.window.location;
	Object.defineProperty( globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true } );
	globalThis.setInterval = intervalStub;
	globalThis.fetch = fetchOverride;

	// Myopie captures the document in a static field when its module first
	// loads, so every boot in this process must point that static at the fresh
	// DOM before the app module evaluates.
	const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
	( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
	await import( '#frontend/app.js?' + query );
	await settle();

	return { dom: dom };
}

test.serial( 'the loaded panel renders the complete active tab state and moves it on click', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const boot: BootResult = await bootPanel( 'journey-tabs', fetchStub );
		const doc: Document = boot.dom.window.document;

		const themesTab: Element | null = doc.querySelector( '#tab-themes' );
		const bandsTab: Element | null = doc.querySelector( '#tab-bands' );
		t.is( themesTab?.getAttribute( 'aria-selected' ), 'true', 'the initial active tab must render aria-selected="true"' );
		t.is( themesTab?.getAttribute( 'tabindex' ), '0', 'the initial active tab must render tabindex="0"' );
		t.is( bandsTab?.getAttribute( 'aria-selected' ), 'false', 'inactive tabs must render aria-selected="false"' );
		t.is( bandsTab?.getAttribute( 'tabindex' ), '-1', 'inactive tabs must render tabindex="-1"' );
		const themesPanel: Element | null = doc.querySelector( '#panel-themes' );
		const bandsPanel: Element | null = doc.querySelector( '#panel-bands' );
		t.is( themesPanel?.getAttribute( 'class' ), 'tab-panel', 'the active panel must render the plain tab-panel class' );
		t.is( bandsPanel?.getAttribute( 'class' ), 'tab-panel hidden', 'inactive panels must render the hidden modifier' );

		( bandsTab as HTMLElement ).click();
		await settle();

		t.is( bandsTab?.getAttribute( 'aria-selected' ), 'true', 'the clicked tab must become selected' );
		t.is( bandsTab?.getAttribute( 'tabindex' ), '0', 'the clicked tab must become focusable' );
		t.is( themesTab?.getAttribute( 'aria-selected' ), 'false', 'the previous tab must lose selection' );
		t.is( bandsPanel?.getAttribute( 'class' ), 'tab-panel', 'the clicked tab panel must be revealed' );
		t.is( themesPanel?.getAttribute( 'class' ), 'tab-panel hidden', 'the previous panel must be hidden' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'keyboard navigation moves focus and the active tab by the arrow, Home, and End semantics', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const boot: BootResult = await bootPanel( 'journey-keys', fetchStub );
		const dom: JSDOM = boot.dom;
		const doc: Document = boot.dom.window.document;

		const tabByData: ( tab: string ) => Element | null = ( tab: string ): Element | null => doc.querySelector( '[data-tab="' + tab + '"]' );
		const pressKey: ( key: string, from: string, expected: string ) => Promise<void> = async ( key: string, from: string, expected: string ): Promise<void> => {
			const fromTab: Element | null = tabByData( from );
			const expectedTab: Element | null = tabByData( expected );
			t.truthy( fromTab, 'the source tab control must render' );
			t.truthy( expectedTab, 'the destination tab control must render' );
			( fromTab as HTMLElement ).focus();
			t.is( doc.activeElement, fromTab, 'the source tab must hold focus before the key press' );
			( fromTab as HTMLElement ).dispatchEvent( new dom.window.KeyboardEvent( 'keydown', { key: key, bubbles: true, cancelable: true } ) );
			await settle();
			t.is( doc.activeElement, expectedTab, `the ${ key } press must move focus to the ${ expected } tab` );
			t.is( expectedTab?.getAttribute( 'aria-selected' ), 'true', `the ${ key } press must select the ${ expected } tab` );
			t.is( fromTab?.getAttribute( 'aria-selected' ), from === expected ? 'true' : 'false', `the ${ key } press must update the ${ from } tab selection state` );
		};

		( tabByData( 'themes' ) as HTMLElement ).focus();
		t.is( doc.activeElement, tabByData( 'themes' ), 'the initially active tab must take focus first' );

		await pressKey( 'ArrowRight', 'themes', 'bands' );
		await pressKey( 'ArrowLeft', 'bands', 'themes' );
		await pressKey( 'End', 'themes', 'stream' );
		await pressKey( 'ArrowRight', 'stream', 'themes' );
		await pressKey( 'ArrowLeft', 'themes', 'stream' );
		await pressKey( 'Home', 'stream', 'themes' );

		const themesPanel: Element | null = doc.querySelector( '#panel-themes' );
		const streamPanel: Element | null = doc.querySelector( '#panel-stream' );
		t.is( themesPanel?.getAttribute( 'class' ), 'tab-panel', 'the final active panel must be visible' );
		t.is( streamPanel?.getAttribute( 'class' ), 'tab-panel hidden', 'the panel left by the last key press must be hidden' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'opening the endpoints tab discovers models once and revisiting must not discover again', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		interface LoggedDiscovery {
			url: string;
			method: string;
			body: string;
		}
		const discoveryLog: LoggedDiscovery[] = [];
		const discoveringFetch: typeof fetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
			const url: string = 'string' === typeof input ? input : input.toString();
			if( url.endsWith( '/api/text/models' ) ) {
				discoveryLog.push( {
					url: url,
					method: init?.method ?? '',
					body: 'string' === typeof init?.body ? init.body : ''
				} );
				return new Response( JSON.stringify( { models: [ { id: 'gpt-4' }, { id: 'gpt-4o' } ] } ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
			}
			return fetchStub( input, init );
		};
		const boot: BootResult = await bootPanel( 'journey-discovery', discoveringFetch );
		const doc: Document = boot.dom.window.document;

		t.is( discoveryLog.length, 0, 'no discovery request may run before the endpoints tab opens' );

		const endpointsTab: Element | null = doc.querySelector( '#tab-endpoints' );
		( endpointsTab as HTMLElement ).click();
		await settle();

		t.is( discoveryLog.length, 1, 'opening endpoints must issue exactly one discovery request' );
		t.is( discoveryLog[ 0 ]?.method, 'POST', 'the discovery request must use POST' );
		t.is( discoveryLog[ 0 ]?.url.endsWith( '/api/text/models' ), true, 'the discovery request must target /api/text/models' );
		const expectedTextUrl: unknown = 'http://localhost:8080/api/v1';
		const requestBody: unknown = JSON.parse( discoveryLog[ 0 ]?.body ?? 'null' );
		t.true( 'object' === typeof requestBody && !!requestBody && expectedTextUrl === ( requestBody as Record<string, unknown> ).url, 'the discovery request must carry the configured text URL' );

		const endpointsPanel: Element | null = doc.querySelector( '#panel-endpoints' );
		t.is( endpointsTab?.getAttribute( 'aria-selected' ), 'true', 'the endpoints tab must become selected' );
		t.is( endpointsPanel?.getAttribute( 'class' ), 'tab-panel', 'the endpoints panel must be revealed' );
		const modelSelect: Element | null = doc.querySelector( 'select[name="text-model"]' );
		t.true( !!modelSelect && !( modelSelect as HTMLSelectElement ).disabled, 'the model select must be enabled once discovery completes' );
		t.truthy( doc.querySelector( 'select[name="text-model"] option[value="gpt-4"]' ), 'the first discovered model must render as a select option' );
		t.truthy( doc.querySelector( 'select[name="text-model"] option[value="gpt-4o"]' ), 'the second discovered model must render as a select option' );

		const bandsTab: Element | null = doc.querySelector( '#tab-bands' );
		( bandsTab as HTMLElement ).click();
		await settle();
		( endpointsTab as HTMLElement ).click();
		await settle();

		t.is( discoveryLog.length, 1, 'returning to endpoints must not issue another discovery request' );
		t.is( endpointsPanel?.getAttribute( 'class' ), 'tab-panel', 'the endpoints panel must be revealed again' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'activating endpoints before config loads must not burn the one-time discovery and must discover once config arrives', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		interface LoggedDiscovery {
			url: string;
			method: string;
		}
		const discoveryLog: LoggedDiscovery[] = [];
		let releaseConfig: Undefinedable<() => void>;
		const configGate: Promise<void> = new Promise<void>( ( resolve: () => void ): void => {
			releaseConfig = resolve;
		} );
		const delayedFetch: typeof fetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
			const url: string = 'string' === typeof input ? input : input.toString();
			if( url.endsWith( '/api/config' ) ) {
				await configGate;
				return new Response( JSON.stringify( configPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
			}
			if( url.endsWith( '/api/text/models' ) ) {
				discoveryLog.push( {
					url: url,
					method: init?.method ?? ''
				} );
				return new Response( JSON.stringify( { models: [ { id: 'gpt-4' } ] } ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
			}
			return fetchStub( input, init );
		};

		// The user opens Endpoints while /api/config is still pending, then
		// the delayed config response arrives.
		const boot: BootResult = await bootPanel( 'journey-discovery-delayed', delayedFetch );
		const doc: Document = boot.dom.window.document;
		const endpointsTab: Element | null = doc.querySelector( '#tab-endpoints' );
		t.truthy( endpointsTab, 'the endpoints tab control must render before config arrives' );
		( endpointsTab as HTMLElement ).click();
		await settle();

		( releaseConfig as Undefinedable<() => void> )?.();
		await settle();

		t.is( discoveryLog.length, 1, 'config arriving while endpoints is active must trigger exactly one discovery request' );
		t.is( discoveryLog[ 0 ]?.method, 'POST', 'the discovery request must use POST' );
		t.is( discoveryLog[ 0 ]?.url.endsWith( '/api/text/models' ), true, 'the discovery request must target /api/text/models' );

		const bandsTab: Element | null = doc.querySelector( '#tab-bands' );
		( bandsTab as HTMLElement ).click();
		await settle();
		( endpointsTab as HTMLElement ).click();
		await settle();

		t.is( discoveryLog.length, 1, 'later tab revisits must not rediscover' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

// Changing the configured text API URL must invalidate any in-flight model
// discovery response immediately — before the 400 ms debounce — so a stale
// response may neither publish its models nor clear the selected model.
// The debounced rediscovery for the new URL must then be the only other
// request, and its failure must leave the prior options, the configured
// model's own option and its visible selection intact.
test.serial( 'changing the text URL invalidates the in-flight discovery response before its debounce', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		interface HeldDiscovery {
			body: string;
			resolve: ( value: Response ) => void;
		}
		const discoveryLog: HeldDiscovery[] = [];
		let discoveryPostCount: number = 0;
		const deferredFetch: typeof fetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
			const url: string = 'string' === typeof input ? input : input.toString();
			if( url.endsWith( '/api/text/models' ) ) {
				discoveryPostCount++;
				return new Promise<Response>( ( resolve: ( value: Response ) => void ): void => {
					discoveryLog.push( { body: 'string' === typeof init?.body ? init.body : '', resolve: resolve } );
				} );
			}
			return fetchStub( input, init );
		};
		const boot: BootResult = await bootPanel( 'journey-discovery-invalidate', deferredFetch );
		const doc: Document = boot.dom.window.document;

		const endpointsTab: Element | null = doc.querySelector( '#tab-endpoints' );
		( endpointsTab as HTMLElement ).click();
		await settle();

		t.is( discoveryLog.length, 1, 'opening endpoints must hold exactly one discovery request in flight' );

		const urlInput: Nullable<HTMLInputElement> = doc.querySelector( '[data-collection="services"] [data-field="url"]' ) as Nullable<HTMLInputElement>;
		t.truthy( urlInput, 'the text URL input must render in the endpoints panel' );
		if( urlInput ) {
			urlInput.value = 'http://localhost:9999/api/v1';
			urlInput.dispatchEvent( new boot.dom.window.Event( 'input', { bubbles: true } ) );
		}

		// Request A resolves while the 400 ms debounce is still pending.
		discoveryLog[ 0 ]?.resolve( new Response( JSON.stringify( { models: [ { id: 'stale-a' } ] } ), { status: 200, headers: { 'Content-Type': 'application/json' } } ) );
		await settle();

		t.is( discoveryLog.length, 1, 'the stale response must not add any discovery POST' );
		t.is( doc.querySelector( 'select[name="text-model"] option[value="stale-a"]' ), null, 'the stale response must not publish its models' );
		t.is( ( doc.querySelector( 'select[name="text-model"]' ) as Nullable<HTMLSelectElement> )?.value, 'gpt-4', 'the stale response must not clear the selected model' );

		// Past the debounce, the rediscovery for the new URL runs and fails.
		await new Promise<void>( ( resolve: () => void ): void => {
			setTimeout( resolve, 450 );
		} );
		await settle();
		t.is( discoveryLog.length, 2, 'the debounced rediscovery must issue exactly one more POST' );
		const newRequestBody: unknown = JSON.parse( discoveryLog[ 1 ]?.body ?? 'null' );
		t.true( 'object' === typeof newRequestBody && !!newRequestBody && 'http://localhost:9999/api/v1' === ( newRequestBody as Record<string, unknown> ).url, 'the rediscovery must target the new URL' );
		discoveryLog[ 1 ]?.resolve( new Response( JSON.stringify( { error: 'provider down' } ), { status: 500, headers: { 'Content-Type': 'application/json' } } ) );
		await settle();

		t.is( discoveryLog.length, 2, 'no extra discovery POST may run' );
		t.is( discoveryPostCount, 2, 'exactly two discovery POSTs must have occurred' );
		t.is( doc.querySelector( 'select[name="text-model"] option[value="stale-a"]' ), null, 'the failed rediscovery must not publish the stale models' );
		t.truthy( doc.querySelector( 'select[name="text-model"] option[value="gpt-4"]' ), 'the failed rediscovery must keep the configured model option' );
		const modelSelectAfterFailure: Nullable<HTMLSelectElement> = doc.querySelector( 'select[name="text-model"]' ) as Nullable<HTMLSelectElement>;
		t.is( modelSelectAfterFailure?.value, 'gpt-4', 'the failed rediscovery must keep the configured model displayed' );
		t.is( doc.querySelector( '.endpoint-note' )?.textContent, 'Model discovery failed', 'the failed rediscovery must surface the discovery error' );

		const bandsTab: Element | null = doc.querySelector( '#tab-bands' );
		( bandsTab as HTMLElement ).click();
		await settle();
		( endpointsTab as HTMLElement ).click();
		await settle();
		t.is( discoveryLog.length, 2, 'returning to endpoints must not discover again' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

// A successful discovery first publishes its complete model list. When the
// URL then changes and the replacement discovery for the new URL fails,
// that failure may replace neither the previously discovered options nor
// the configured model's own visible selection: the earlier list stays
// selectable while the error note explains the failure.
test.serial( 'a failed replacement discovery keeps the previously discovered options and the selected model', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const discoveryBodies: string[] = [];
		let discoveryCount: number = 0;
		const failingFetch: typeof fetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
			const url: string = 'string' === typeof input ? input : input.toString();
			if( url.endsWith( '/api/text/models' ) ) {
				discoveryCount++;
				discoveryBodies.push( 'string' === typeof init?.body ? init.body : '' );
				if( 1 === discoveryCount ) {
					return new Response( JSON.stringify( { models: [ { id: 'gpt-4' }, { id: 'gpt-4o' } ] } ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
				}
				return new Response( JSON.stringify( { error: 'provider down' } ), { status: 500, headers: { 'Content-Type': 'application/json' } } );
			}
			return fetchStub( input, init );
		};
		const boot: BootResult = await bootPanel( 'journey-discovery-failure-keeps-models', failingFetch );
		const doc: Document = boot.dom.window.document;

		const endpointsTab: Element | null = doc.querySelector( '#tab-endpoints' );
		( endpointsTab as HTMLElement ).click();
		await settle();

		t.is( discoveryCount, 1, 'opening endpoints must run exactly one discovery request' );
		t.truthy( doc.querySelector( 'select[name="text-model"] option[value="gpt-4"]' ), 'the successful discovery must publish the configured model as an option' );
		t.truthy( doc.querySelector( 'select[name="text-model"] option[value="gpt-4o"]' ), 'the successful discovery must publish the additional discovered option' );
		const modelSelect: Nullable<HTMLSelectElement> = doc.querySelector( 'select[name="text-model"]' ) as Nullable<HTMLSelectElement>;
		t.true( !!modelSelect && !modelSelect.disabled, 'the model select must stay enabled after the successful discovery' );
		t.is( modelSelect?.value, 'gpt-4', 'the configured model must stay selected after the successful discovery' );

		const urlInput: Nullable<HTMLInputElement> = doc.querySelector( '[data-collection="services"] [data-field="url"]' ) as Nullable<HTMLInputElement>;
		t.truthy( urlInput, 'the text URL input must render in the endpoints panel' );
		if( urlInput ) {
			urlInput.value = 'http://localhost:9999/api/v1';
			urlInput.dispatchEvent( new boot.dom.window.Event( 'input', { bubbles: true } ) );
		}

		// Past the debounce, the rediscovery for the new URL runs and fails.
		await new Promise<void>( ( resolve: () => void ): void => {
			setTimeout( resolve, 450 );
		} );
		await settle();

		t.is( discoveryCount, 2, 'the debounced rediscovery must issue exactly one more request' );
		const newRequestBody: unknown = JSON.parse( discoveryBodies[ 1 ] ?? 'null' );
		t.true( 'object' === typeof newRequestBody && !!newRequestBody && 'http://localhost:9999/api/v1' === ( newRequestBody as Record<string, unknown> ).url, 'the rediscovery must target the new URL' );
		t.is( discoveryCount, 2, 'the failed rediscovery must not trigger any further discovery' );
		t.truthy( doc.querySelector( 'select[name="text-model"] option[value="gpt-4o"]' ), 'the failed rediscovery must keep the previously discovered option selectable' );
		t.truthy( doc.querySelector( 'select[name="text-model"] option[value="gpt-4"]' ), 'the failed rediscovery must keep the configured model option visible' );
		const modelSelectAfterFailure: Nullable<HTMLSelectElement> = doc.querySelector( 'select[name="text-model"]' ) as Nullable<HTMLSelectElement>;
		t.true( !!modelSelectAfterFailure && !modelSelectAfterFailure.disabled, 'the failed rediscovery must leave the model select enabled' );
		t.is( modelSelectAfterFailure?.value, 'gpt-4', 'the failed rediscovery must keep the configured model displayed' );
		t.is( doc.querySelector( '.endpoint-note' )?.textContent, 'Model discovery failed', 'the failed rediscovery must surface the discovery error' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'a save operation renders inert and aria-busy="true", then restores them', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		let releaseBands: Undefinedable<() => void>;
		const deferredFetch: typeof fetch = async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
			const url: string = 'string' === typeof input ? input : input.toString();
			if( url.endsWith( '/api/bands' ) ) {
				await new Promise<void>( ( resolve: () => void ): void => {
					releaseBands = resolve;
				} );
				return new Response( JSON.stringify( configPayload ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
			}
			return fetchStub( input, init );
		};
		const boot: BootResult = await bootPanel( 'journey-save', deferredFetch );
		const doc: Document = boot.dom.window.document;

		const bandsBody: Element | null = doc.querySelector( '#panel-bands .section-body' );
		t.truthy( bandsBody, 'the bands section body must render' );
		const saveButton: Element | null = doc.querySelector( '[data-action="saveBands"]' );
		t.truthy( saveButton, 'the bands save button must render' );
		( saveButton as HTMLElement ).click();
		await settle();

		t.is( bandsBody?.getAttribute( 'aria-busy' ), 'true', 'the saving section must render aria-busy="true"' );
		t.true( !!bandsBody && bandsBody.hasAttribute( 'inert' ), 'the saving section must render the inert flag' );
		t.true( !!saveButton && ( saveButton as HTMLButtonElement ).disabled, 'the saving save button must render disabled' );

		( releaseBands as Undefinedable<() => void> )?.();
		await settle();

		t.is( bandsBody?.getAttribute( 'aria-busy' ), 'false', 'the section must restore aria-busy="false" after the save' );
		t.true( !!bandsBody && !bandsBody.hasAttribute( 'inert' ), 'the section must drop the inert flag after the save' );
		t.true( !!saveButton && !( saveButton as HTMLButtonElement ).disabled, 'the save button must be enabled again after the save' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

type SavedSection = Record<string, unknown> & { services: Array<Record<string, unknown>> };

// Boots the panel on the endpoints tab with a saved key on both endpoints and
// records the body of every settings save and model discovery.
async function bootWithSavedKeys( query: string ): Promise<{ doc: Document; event: ( name: string ) => Event; saves: Array<Record<string, SavedSection>>; discoveries: Array<Record<string, unknown>> }> {
	const saves: Array<Record<string, SavedSection>> = [];
	const discoveries: Array<Record<string, unknown>> = [];
	const boot: BootResult = await bootPanel( query, async ( input: RequestInfo | URL, init?: RequestInit ): Promise<Response> => {
		const url: string = 'string' === typeof input ? input : input.toString();
		let returnValue: Response;
		if( url.endsWith( '/api/config' ) ) {
			returnValue = new Response( JSON.stringify( {
				...configPayload,
				audio: { url: 'http://localhost:8001', api: 'acestep', apiKeySet: true },
				text: { active: 'a', services: [ { id: 'a', enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', model: 'gpt-4', apiKeySet: true } ] }
			} ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( url.endsWith( '/api/settings' ) ) {
			saves.push( JSON.parse( init?.body as string ) );
			returnValue = new Response( '{}', { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else if( url.endsWith( '/api/text/models' ) ) {
			discoveries.push( JSON.parse( init?.body as string ) );
			returnValue = new Response( JSON.stringify( { models: [ { id: 'gpt-4' } ] } ), { status: 200, headers: { 'Content-Type': 'application/json' } } );
		} else {
			returnValue = await fetchStub( input, init );
		}
		return returnValue;
	} );
	const doc: Document = boot.dom.window.document;
	( doc.querySelector( '#tab-endpoints' ) as HTMLElement ).click();
	await settle();
	return { doc, event: ( name: string ): Event => new boot.dom.window.Event( name, { bubbles: true } ), saves, discoveries };
}

test.serial( 'saving endpoints with untouched key fields leaves the saved keys to the server', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const { doc, event, saves, discoveries } = await bootWithSavedKeys( 'journey-keys-kept' );
		t.false( 'apiKey' in ( discoveries[ 0 ] ?? { apiKey: '' } ), 'the discovery must rely on the saved key' );

		const keyInput: HTMLInputElement = doc.querySelector( '[data-collection="services"] [data-field="apiKey"]' ) as HTMLInputElement;
		t.is( keyInput.value, '' );
		// Typing and erasing leaves the field as it was
		keyInput.value = 'x';
		keyInput.dispatchEvent( event( 'input' ) );
		keyInput.value = '';
		keyInput.dispatchEvent( event( 'input' ) );

		( doc.querySelector( '[data-action="saveEndpoints"]' ) as HTMLElement ).click();
		await settle();
		t.is( saves.length, 1 );
		t.false( 'apiKey' in saves[ 0 ].text.services[ 0 ] );
		t.false( 'apiKey' in saves[ 0 ].audio );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'saving endpoints sends a newly typed key', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const { doc, event, saves } = await bootWithSavedKeys( 'journey-keys-typed' );
		const keyInput: HTMLInputElement = doc.querySelector( '[data-collection="services"] [data-field="apiKey"]' ) as HTMLInputElement;
		keyInput.value = 'typed-key';
		keyInput.dispatchEvent( event( 'input' ) );
		( doc.querySelector( '[data-action="saveEndpoints"]' ) as HTMLElement ).click();
		await settle();
		t.is( saves[ 0 ]?.text.services[ 0 ]?.apiKey, 'typed-key' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'Remove key hides the saved-key note and clears that key on save', async ( t: ExecutionContext ) => {
	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		const { doc, saves } = await bootWithSavedKeys( 'journey-keys-removed' );
		const removeButton: Nullable<HTMLElement> = doc.querySelector( '[data-action="removeAudioKey"]' ) as Nullable<HTMLElement>;
		t.truthy( removeButton, 'a saved key must offer its removal' );
		removeButton?.click();
		await settle();
		t.is( doc.querySelector( '[data-action="removeAudioKey"]' ), null );
		t.truthy( doc.querySelector( '[data-action="removeServiceKey"]' ), 'the other endpoint keeps its key' );
		( doc.querySelector( '[data-action="saveEndpoints"]' ) as HTMLElement ).click();
		await settle();
		t.is( saves[ 0 ]?.audio.apiKey, '' );
		t.false( 'apiKey' in saves[ 0 ].text.services[ 0 ] );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );

test.serial( 'frontend app boots against normal artifacts and renders the panel', async ( t ) => {
	const dom: JSDOM = new JSDOM( '<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' } );

	const savedGlobals: BrowserGlobals = captureGlobals();
	try {
		globalThis.window = dom.window as unknown as Window & typeof globalThis;
		globalThis.document = dom.window.document;
		globalThis.Node = dom.window.Node;
		globalThis.HTMLElement = dom.window.HTMLElement;
		globalThis.Element = dom.window.Element;
		globalThis.location = dom.window.location;
		Object.defineProperty( globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true } );
		globalThis.fetch = fetchStub;
		globalThis.setInterval = intervalStub;

		const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
		( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
		await import( '#frontend/app.js' );
		await settle();

		const appEl: Nullable<HTMLElement> = dom.window.document.getElementById( 'app' );
		t.truthy( appEl );
		t.true( 0 < ( appEl as HTMLElement ).children.length, 'panel root must be rendered' );
		t.is( dom.window.document.querySelectorAll( '[data-tab]' ).length, 5, 'five tab controls must be rendered' );
		const heading: Nullable<Element> = dom.window.document.querySelector( 'h1.visually-hidden' );
		t.truthy( heading );
		t.is( heading?.textContent, 'aiCast control panel' );
		const listenerCount: Nullable<Element> = dom.window.document.querySelector( '.listener-count' );
		t.is( listenerCount?.textContent, '2', 'a fetched status field must be rendered' );
	} finally {
		restoreGlobals( savedGlobals );
	}
} );
