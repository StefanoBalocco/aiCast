import test from 'ava';
import { JSDOM } from 'jsdom';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import type Myopie from '@stefanobalocco/myopie.js';
import { settle } from './fixtures.js';

// Behavior-level regression for the published production bundle: the booted
// page (www/app.min.js rendering through www/panel.min.mjs) must expose
// exactly one visible, non-hidden tab panel whose section carries its own
// form content, before any interaction and after a tab transition.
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

interface PanelObservation {
	panel: string;
	hidden: boolean;
	sectionTitle: string;
	formPresent: boolean;
}

// Reads the rendered tab-panel state straight from the live DOM: a panel is
// non-hidden only when its class lacks the hidden modifier, and it counts as
// content-bearing only when its own section form is present inside it.
function observePanels( doc: Document ): PanelObservation[] {
	const expectedForms: Record<string, string> = {
		themes: '[data-action="addTheme"]',
		bands: 'input[data-field="name"]',
		endpoints: 'input[name="audio-url"]',
		generation: 'input[name="gen-audio-duration"]',
		stream: 'input[name="stream-port"]'
	};
	const observations: PanelObservation[] = [];
	const sections: NodeListOf<Element> = doc.querySelectorAll( 'section[data-panel]' );
	for( const section of sections ) {
		const panel: string = section.getAttribute( 'data-panel' ) ?? '';
		const classAttribute: string = section.getAttribute( 'class' ) ?? '';
		observations.push( {
			panel: panel,
			hidden: -1 !== classAttribute.split( ' ' ).indexOf( 'hidden' ),
			sectionTitle: ( section.querySelector( 'h2' )?.textContent ?? '' ).trim(),
			formPresent: !!section.querySelector( expectedForms[ panel ] ?? '[data-action]' )
		} );
	}
	return observations;
}

function visiblePanelNames( observations: PanelObservation[] ): string[] {
	return observations.filter( ( observation: PanelObservation ): boolean => !observation.hidden ).map( ( observation: PanelObservation ): string => observation.panel );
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

// Boots the published www bundle: the body directive points at the published
// renderer next to www/app.min.js, exactly as the generated page does.
async function bootPublishedPage( dom: JSDOM, cacheToken: string ): Promise<void> {
	const MyopieClass: typeof Myopie = ( await import( '@stefanobalocco/myopie.js' ) ).default;
	( MyopieClass as unknown as { t: Document } ).t = dom.window.document;
	document.body.dataset.panelRenderer = './panel.min.mjs';
	const appModuleUrl: string = pathToFileURL( path.resolve( 'www', 'app.min.js' ) ).href + '?' + cacheToken;
	await import( appModuleUrl );
	await settle( 30 );
}

test.serial( 'the published page renders exactly one visible tab panel with its form content on load', async ( t ) => {
	const dom: JSDOM = installDom();
	await bootPublishedPage( dom, 'tabs-init' );

	const observations: PanelObservation[] = observePanels( document );
	t.is( observations.length, 5, 'all five tab panels must exist in the DOM once config has loaded' );
	t.deepEqual( visiblePanelNames( observations ), [ 'themes' ], 'exactly the themes panel must be visible with bands configured' );
	const active: PanelObservation | undefined = observations.find( ( observation: PanelObservation ): boolean => 'themes' === observation.panel );
	t.truthy( active, 'the themes panel must render' );
	t.is( active?.sectionTitle, 'Themes', 'the visible panel must carry its own section title' );
	t.true( true === active?.formPresent, 'the visible panel must contain its expected form content' );
	for( const observation of observations ) {
		if( 'themes' !== observation.panel ) {
			t.true( observation.hidden, `the ${ observation.panel } panel must stay hidden while themes is active` );
		}
	}
	t.is( document.querySelectorAll( '[data-tab]' ).length, 5, 'the five tab controls must render' );
	const activeTab: Element | null = document.querySelector( '[role="tab"][aria-selected="true"]' );
	t.is( activeTab?.getAttribute( 'data-tab' ), 'themes', 'the themes tab must start selected' );
} );

test.serial( 'the published page moves the single visible panel with its form content on a tab transition', async ( t ) => {
	const dom: JSDOM = installDom();
	await bootPublishedPage( dom, 'tabs-move' );

	const bandsTab: Element | null = document.querySelector( '#tab-bands' );
	t.truthy( bandsTab, 'the bands tab control must render' );
	( bandsTab as HTMLElement ).click();
	await settle( 30 );

	const observations: PanelObservation[] = observePanels( document );
	t.deepEqual( visiblePanelNames( observations ), [ 'bands' ], 'exactly the bands panel must be visible after the transition' );
	const active: PanelObservation | undefined = observations.find( ( observation: PanelObservation ): boolean => 'bands' === observation.panel );
	t.truthy( active, 'the bands panel must render' );
	t.is( active?.sectionTitle, 'Bands', 'the visible panel must carry its own section title' );
	t.true( true === active?.formPresent, 'the visible panel must contain its expected form content' );
	const activeTab: Element | null = document.querySelector( '[role="tab"][aria-selected="true"]' );
	t.is( activeTab?.getAttribute( 'data-tab' ), 'bands', 'the bands tab must become the selected one' );
} );
