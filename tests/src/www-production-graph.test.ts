import test from 'ava';
import { JSDOM } from 'jsdom';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PanelRendererData } from '#frontend/panel';
import type { Nullable, Undefinedable } from '#frontend/types.js';

// Normalized display model mirrored locally as a typed fixture literal: the
// app keeps its status normalizer private, so the live on-air state is spelled
// out exactly as the app derives it (on-air classes, Live text, index dash).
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
	counts: Record<string, unknown>[];
}

const wwwDir: string = path.resolve( 'www' );

interface ImportMap {
	imports: Record<string, string>;
}

function isImportMap( value: unknown ): value is ImportMap {
	let returnValue: boolean = false;
	if( 'object' === typeof value && value ) {
		const record: Record<string, unknown> = value as Record<string, unknown>;
		if( 'object' === typeof record.imports && record.imports ) {
			const imports: Record<string, unknown> = record.imports as Record<string, unknown>;
			const entries: [ string, unknown ][] = Object.entries( imports );
			returnValue = entries.every( ( entry: [ string, unknown ] ): boolean => 'string' === typeof entry[ 1 ] );
		}
	}
	return returnValue;
}

async function readImportMap(): Promise<ImportMap> {
	const html: string = await fs.readFile( path.join( wwwDir, 'index.html' ), 'utf8' );
	const match: RegExpMatchArray | null = html.match( /<script type="importmap">([\s\S]*?)<\/script>/ );
	if( !match ) {
		throw new Error( 'www/index.html must contain an import map script' );
	}
	const parsed: unknown = JSON.parse( match[ 1 ] );
	if( !isImportMap( parsed ) ) {
		throw new Error( 'the www import map must be an object of string mappings' );
	}
	return parsed;
}

// Extracts every static and dynamic module specifier from minified ESM:
// `import{...}from"x"`, `import"x"`, `export{...}from"x"` and `import("x")`.
function extractSpecifiers( code: string ): string[] {
	const specifiers: string[] = [];
	const patterns: RegExp[] = [
		/from\s*["']([^"']+)["']/g,
		/import\s*\(\s*["']([^"']+)["']\s*\)/g,
		/(?:^|[;\s])import\s*["']([^"']+)["']/g
	];
	for( const pattern of patterns ) {
		let match: RegExpExecArray | null = pattern.exec( code );
		while( match ) {
			specifiers.push( match[ 1 ] );
			match = pattern.exec( code );
		}
	}
	return specifiers;
}

function isExternal( specifier: string ): boolean {
	return 'https://' === specifier.slice( 0, 8 ) || 'http://' === specifier.slice( 0, 7 ) || 'data:' === specifier.slice( 0, 5 );
}

// Resolves one module specifier the way the browser would on the published
// page: import map for bare specifiers, www-relative for ./ and ../ paths.
// Returns null only when the specifier can never resolve on the page.
function resolveSpecifier( specifier: string, importMap: Record<string, string> ): string | null {
	let returnValue: string | null = null;
	const relative: boolean = './' === specifier.slice( 0, 2 ) || '../' === specifier.slice( 0, 2 );
	if( relative ) {
		returnValue = specifier;
	} else {
		const mapped: Undefinedable<string> = importMap[ specifier ];
		if( mapped ) {
			returnValue = mapped;
		}
	}
	return returnValue;
}

// Live on-air display state derived from a polled status with listeners 3,
// readyCount 4, totalPlays 7, and current index 2.
const rendererStatus: PanelStatusView = {
	readyVisible: true,
	onAir: true,
	lampClass: 'lamp on',
	airStateClass: 'air-state on',
	airStateText: 'Live',
	listeners: 3,
	readyCount: 4,
	totalPlays: 7,
	generating: false,
	bandName: 'Band A',
	title: 'Rain Song',
	index: '2',
	textApi: 'chat',
	textErrors: [],
	themeErrors: [],
	counts: []
};

// Fully decorated display model: band and theme rows carry every derived
// presentation field the compiled template binds, mirroring the app's
// _decorate output, so only a renderer that executes the whole template passes.
const rendererConfig: Record<string, unknown> = {
	stationName: 'Test Station',
	listen: { host: '127.0.0.1', port: 8008 },
	dataDir: './data',
	bands: [ {
		bandKey: 'abc',
		name: 'Band A',
		style: 'dark pop',
		description: 'Live set description',
		language: 'en',
		isNew: false,
		cardClass: 'band-card',
		moveUpDisabled: true,
		moveDownDisabled: true
	} ],
	themes: [ {
		band: 'abc',
		prompt: 'rain',
		enabled: true,
		audioDuration: 180,
		audioDurationPlaceholder: 180,
		options: [ { value: 'abc', label: 'Band A', selected: true } ],
		plays: 7,
		songIndex: 8,
		ribbonLive: true,
		ribbonNext: false,
		enabledClass: 'switch on',
		ariaPressed: 'true',
		nextBtnClass: 'next-btn',
		nextAriaPressed: 'false',
		moveUpDisabled: true,
		moveDownDisabled: true
	} ],
	audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep' },
	text: { active: 'a', services: [ { id: 'a', enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', apiKeySet: false, model: 'gpt-4' } ] },
	generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
};

// Complete display model for the published renderer: every literal the panel
// template reads, with a live status and a non-null configured station.
const rendererData: PanelRendererData = {
	config: rendererConfig,
	status: rendererStatus,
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
	textService: 0,
	textView: {
		serviceOptions: [ { value: 'a', label: 'Local server', selected: true } ],
		serviceDisabled: false,
		modelPath: 'config/text/services/0/model',
		levelPath: 'config/text/services/0/reasoningEffort',
		modelOptions: [ { value: 'gpt-4', label: 'gpt-4', selected: true } ],
		modelDisabled: false,
		levelDefault: { value: '', label: 'Model default', selected: true },
		levelOptions: [],
		levelDisabled: false,
		levelNote: '',
		cards: [ { key: 'a', enabled: true, errorNote: '', namePlaceholder: 'openai-localhost:8080-api-v1', name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', urlVisible: true, apiKeySet: false, typeOptions: [ { value: 'openai', label: 'OpenAI compatible', selected: true } ], removeLabel: 'Remove service Local server', removeKeyLabel: 'Remove key of Local server' } ]
	},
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
	copyFeedback: ''
};

test( 'every static and dynamic import on the production page resolves to a published file', async ( t ) => {
	const importMap: ImportMap = await readImportMap();
	const localAssets: string[] = ( await fs.readdir( wwwDir ) ).filter( ( file: string ): boolean => /\.m?(?:js|mjs)$/.test( file ) );
	const missing: string[] = [];
	const unmapped: string[] = [];

	for( const asset of localAssets ) {
		const code: string = await fs.readFile( path.join( wwwDir, asset ), 'utf8' );
		for( const specifier of extractSpecifiers( code ) ) {
			const withoutQuery: string = specifier.split( '?' )[ 0 ] ?? specifier;
			if( isExternal( withoutQuery ) ) {
				continue;
			}
			const target: string | null = resolveSpecifier( withoutQuery, importMap.imports );
			if( !target ) {
				unmapped.push( `${ asset } -> ${ specifier }` );
				continue;
			}
			if( isExternal( target ) ) {
				continue;
			}
			const targetPath: string = path.resolve( wwwDir, target.split( '?' )[ 0 ] ?? target );
			const exists: boolean = await fs.access( targetPath ).then( (): boolean => true, (): boolean => false );
			if( !exists ) {
				missing.push( `${ asset } -> ${ specifier } (${ target })` );
			}
		}
	}

	t.deepEqual( unmapped, [], 'every local bare specifier must have an exact import-map mapping' );
	t.deepEqual( missing, [], 'every resolved import target must exist as a published www file' );
} );

test( 'the import map and page directives reference only published files or pinned external URLs', async ( t ) => {
	const html: string = await fs.readFile( path.join( wwwDir, 'index.html' ), 'utf8' );
	const importMap: ImportMap = await readImportMap();
	const missing: string[] = [];

	for( const [ specifier, target ] of Object.entries( importMap.imports ) ) {
		if( isExternal( target ) ) {
			t.true( 'https:' === target.slice( 0, 6 ), `${ specifier } must map to a pinned https URL` );
			continue;
		}
		const exists: boolean = await fs.access( path.resolve( wwwDir, target ) ).then( (): boolean => true, (): boolean => false );
		if( !exists ) {
			missing.push( `${ specifier } -> ${ target }` );
		}
	}

	const pageDirectives: string[] = [];
	const scriptMatch: RegExpMatchArray | null = html.match( /<script type="module" src="([^"]+)"/ );
	if( scriptMatch ) {
		pageDirectives.push( scriptMatch[ 1 ] );
	}
	const rendererMatch: RegExpMatchArray | null = html.match( /data-panel-renderer="([^"]+)"/ );
	if( rendererMatch ) {
		pageDirectives.push( rendererMatch[ 1 ] );
	}
	for( const directive of pageDirectives ) {
		const target: string = directive.split( '?' )[ 0 ] ?? directive;
		const exists: boolean = await fs.access( path.resolve( wwwDir, target ) ).then( (): boolean => true, (): boolean => false );
		if( !exists ) {
			missing.push( `page directive -> ${ directive }` );
		}
	}

	t.deepEqual( missing, [], 'every import-map entry and page directive must resolve to a published file' );
} );

// End-to-end proof of the page's actual dynamic renderer path: the body
// directive must be the tokenized minified module, its resolved pathname must
// stay under the www root, and the exact versioned href — shake256 cache token
// kept, exactly as the browser fetches it — must load and execute into the
// complete panel HTML.
test( 'the dynamic renderer referenced by the page body loads and executes from www', async ( t ) => {
	const html: string = await fs.readFile( path.join( wwwDir, 'index.html' ), 'utf8' );
	const pageDocument: Document = new JSDOM( html ).window.document;
	const rendererDirective: string = pageDocument.body.dataset.panelRenderer ?? '';
	t.regex( rendererDirective, /^\.\/panel\.min\.mjs\?[A-Za-z0-9_-]{16}$/, 'body[data-panel-renderer] must be exactly ./panel.min.mjs with a 16-char shake256-96 token' );

	const resolved: URL = new URL( rendererDirective, pathToFileURL( path.join( wwwDir, 'index.html' ) ) );
	const resolvedHref: string = resolved.href;
	const wwwRootHref: string = pathToFileURL( wwwDir + path.sep ).href;
	const wwwRootPathname: string = new URL( wwwRootHref ).pathname;
	t.true( resolved.pathname.startsWith( wwwRootPathname ), 'the resolved renderer pathname must stay under the www root' );
	t.true( resolved.pathname.endsWith( '/panel.min.mjs' ), 'the resolved renderer pathname must point at the published panel.min.mjs' );
	t.regex( resolved.search, /^\?[A-Za-z0-9_-]{16}$/, 'the resolved renderer must keep its 16-char shake256-96 cache token' );

	const rendererModule: unknown = await import( resolvedHref );
	const moduleRecord: Nullable<Record<string, unknown>> = ( 'object' === typeof rendererModule && rendererModule ) ? rendererModule as Record<string, unknown> : null;
	const renderer: unknown = moduleRecord?.default;
	if( 'function' === typeof renderer ) {
		// The runtime check above proves callability; this pins the template contract.
		const render: ( data: PanelRendererData ) => string = renderer as ( data: PanelRendererData ) => string;
		const panelHtml: string = render( rendererData );
		t.true( panelHtml.includes( '<h1 class="visually-hidden">aiCast control panel</h1>' ), 'the executed renderer must yield the panel heading' );
		t.true( panelHtml.includes( 'class="lamp on"' ), 'the executed renderer must yield the on-air lamp class' );
		t.true( panelHtml.includes( '>Live</span>' ), 'the executed renderer must yield the Live air-state text' );
		t.true( panelHtml.includes( 'class="band-card"' ), 'the executed renderer must yield the decorated band card' );
		t.true( panelHtml.includes( 'aria-busy="false"' ), 'the executed renderer must yield an explicit aria-busy="false"' );
		t.true( panelHtml.includes( 'aria-selected="true"' ) && panelHtml.includes( 'class="tab-panel"' ), 'the executed renderer must yield the active tab and its visible panel' );
		t.false( panelHtml.includes( 'data-tdal-' ), 'no unresolved jTDAL directive may reach the compiled output' );
	} else {
		t.fail( 'the published module must export a callable default renderer' );
	}
} );
