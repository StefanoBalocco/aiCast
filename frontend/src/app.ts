import Myopie from '@stefanobalocco/myopie.js';
import { activePanelTabId, nextPanelTabIndex, panelTabIds } from '#frontend/panel-nav.js';
import type { PanelTabId } from '#frontend/panel-nav.js';
import { apiErrorMessages } from '#frontend/error-messages.js';
import { isRecord, levelChoices, parseLevels, parseModels, serviceName, textTypeLabels } from '#frontend/text-services.js';
import type { LevelChoices, LevelOption, ModelLevels, TextModel, TextServiceType } from '#frontend/text-services.js';
import type { PanelRendererData } from '#frontend/panel';
import type { Nullable, Undefinedable } from './types.js';

// Raw shapes served by /api/status, kept distinct from the display types.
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

interface PanelStatus {
	onAir: boolean;
	listeners: number;
	current?: PanelStatusCurrent;
	readyCount: number;
	generating: boolean;
	totalPlays: number;
	textApi?: string;
	textService?: string;
	textErrors: PanelTextError[];
	themeErrors: PanelThemeError[];
	audioError?: string;
	counts: PanelStatusCount[];
}

// The text service the daemon turned off, and why.
interface PanelTextError {
	service: string;
	reason: string;
}

// The theme the daemon turned off, and why.
interface PanelThemeError {
	band: string;
	themeKey: string;
	reason: string;
}

// An entry of the problems row: its text and the action that opens its tab.
interface PanelProblem {
	text: string;
	action: 'openThemes' | 'openEndpoints';
}

// Complete display model: every literal default and presentation class the
// panel template reads, so templates bind direct paths only.
interface StatusView {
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
	textService?: string;
	textErrors: PanelTextError[];
	themeErrors: PanelThemeError[];
	audioError: string;
	counts: PanelStatusCount[];
}

const displayDash: string = '—';
const defaultTextApi: string = 'auto';
const offAirText: string = 'Off air';

function displayOrDash( value?: string | number ): string {
	return String( value || displayDash );
}

// The numeric fields of /api/status are counter and position values: whole,
// non-negative and within the safe integer range. A non-number and any real
// number outside that domain — negative, fractional, NaN or Infinity, beyond
// Number.MAX_SAFE_INTEGER — makes the payload malformed.
function isCountValue( value: unknown ): boolean {
	return 'number' === typeof value && Number.isSafeInteger( value ) && 0 <= value;
}

function normalizeStatusView( status?: PanelStatus ): StatusView {
	let returnValue: StatusView;
	if( !status ) {
		returnValue = {
			readyVisible: false,
			onAir: false,
			lampClass: 'lamp',
			airStateClass: 'air-state',
			airStateText: offAirText,
			listeners: 0,
			readyCount: 0,
			totalPlays: 0,
			generating: false,
			bandName: displayDash,
			title: displayDash,
			index: displayDash,
			textApi: defaultTextApi,
			textErrors: [],
			themeErrors: [],
			audioError: '',
			counts: []
		};
	} else {
		const onAir: boolean = status.onAir;
		returnValue = {
			readyVisible: true,
			onAir: onAir,
			lampClass: onAir ? 'lamp on' : 'lamp',
			airStateClass: onAir ? 'air-state on' : 'air-state',
			airStateText: onAir ? 'Live' : offAirText,
			listeners: status.listeners,
			readyCount: status.readyCount,
			totalPlays: status.totalPlays,
			generating: status.generating,
			bandName: displayOrDash( status.current?.bandName ),
			title: displayOrDash( status.current?.title ),
			index: displayOrDash( status.current?.index ),
			textApi: status.textApi || defaultTextApi,
			textService: status.textService,
			textErrors: status.textErrors,
			themeErrors: status.themeErrors,
			audioError: status.audioError ? 'Last audio error: ' + status.audioError : '',
			counts: status.counts
		};
	}
	return returnValue;
}

// Fixed client fallbacks per operation: server or network failure text is
// never rendered; the sanitizer only passes known non-value API messages.
type SaveName = 'Bands' | 'Themes' | 'Endpoints' | 'Generation' | 'Stream';

const saveErrorMessages: Record<SaveName, string> = {
	Bands: 'Unable to save bands',
	Themes: 'Unable to save themes',
	Endpoints: 'Unable to save endpoints',
	Generation: 'Unable to save settings',
	Stream: 'Unable to save stream listener'
};

interface PanelBand {
	bandKey?: string;
	name: string;
	style: string;
	description: string;
	language?: string;
	isNew?: boolean;
	cardClass?: string;
	moveUpDisabled?: boolean;
	moveDownDisabled?: boolean;
}

interface PanelThemeOption {
	value: string;
	label: string;
	selected: boolean;
}

interface PanelTheme {
	// The key the server gives a saved theme, and the band and key it had when
	// loaded: the errors of the status name a theme with them.
	themeKey?: string;
	identity?: string;
	errorNote?: string;
	band: string;
	prompt?: string;
	enabled: boolean;
	audioDuration?: number | string;
	options?: PanelThemeOption[];
	plays?: number;
	ribbonLive?: boolean;
	ribbonNext?: boolean;
	songIndex?: number;
	enabledClass?: string;
	ariaPressed?: string;
	nextBtnClass?: string;
	nextAriaPressed?: string;
	audioDurationPlaceholder?: number;
	moveUpDisabled?: boolean;
	moveDownDisabled?: boolean;
}

interface PanelSlot {
	plays: number;
	live: boolean;
	next: boolean;
	nextForced: boolean;
}

interface PanelListenConfig {
	host: string;
	port: number;
}

interface PanelAudioConfig {
	url: string;
	apiKey?: string;
	apiKeySet: boolean;
	api: string;
	model: string;
}

interface AudioModel {
	id: string;
}

// The model controls of the Audio box, derived from the audio configuration and
// the model list.
interface AudioView {
	audioCpp: boolean;
	modelOptions: LevelOption[];
	modelDisabled: boolean;
}

interface PanelTextService {
	id?: string;
	// Identity of the card in the panel: the id, or a local one for a new entry.
	key: string;
	enabled: boolean;
	name: string;
	type: TextServiceType;
	url: string;
	apiKey?: string;
	apiKeySet: boolean;
	model: string;
	reasoningEffort?: string;
	sessionHeader?: boolean;
}

interface PanelTextConfig {
	active: string;
	services: PanelTextService[];
}

interface PanelServiceCard {
	key: string;
	enabled: boolean;
	errorNote: string;
	namePlaceholder: string;
	name: string;
	type: TextServiceType;
	url: string;
	apiKeySet: boolean;
	sessionHeader: boolean;
	typeOptions: LevelOption[];
	removeLabel: string;
	removeKeyLabel: string;
}

// The Endpoints tab text part, derived from the configuration, the service in
// use and its model list.
interface TextView {
	serviceOptions: LevelOption[];
	serviceDisabled: boolean;
	modelPath: string;
	levelPath: string;
	modelOptions: LevelOption[];
	modelDisabled: boolean;
	levelDefault: LevelOption;
	levelOptions: LevelOption[];
	levelDisabled: boolean;
	levelNote: string;
	inUseNote: string;
	cards: PanelServiceCard[];
}

interface PanelGenerationConfig {
	audioDuration: number;
	inferenceSteps?: number | string;
	quality?: number | string;
	lookahead: number;
	disableRejectedThemes?: boolean;
}

// One tab bar entry: identity (id/tab/controls), the accessible label and the
// three state fields the repeated tab button and its panel section bind.
interface PanelTab {
	id: string;
	tab: PanelTabId;
	controls: string;
	label: string;
	ariaLabel: string;
	ariaSelected: string;
	tabIndex: string;
	panelClass: string;
	unsavedClass: string;
}

interface PanelConfig {
	stationName: string;
	listen: PanelListenConfig;
	dataDir: string;
	bands: PanelBand[];
	themes: PanelTheme[];
	audio: PanelAudioConfig;
	text: PanelTextConfig;
	generation: PanelGenerationConfig;
	streamListen?: PanelListenConfig;
}

// The renderer is a build-time compiled module; boot only once it is loaded.
// Production pages publish the versioned renderer URL on the body element so
// the browser busts its cache; Node/jsdom tests fall back to the package alias.
const rendererSpecifier: string = document.body.dataset.panelRenderer ?? '#frontend/panel';
const rendererModule: typeof import( '#frontend/panel' ) = await import( rendererSpecifier ) as typeof import( '#frontend/panel' );
const render: ( data: PanelRendererData ) => string = rendererModule.default;

// Initial presentation values mirror an active bands tab (the pre-config
// default) and an idle, enabled save state; every template string is seeded
// so the very first render is complete.
const initialTabs: PanelTab[] = [
	{ id: 'tab-themes', tab: 'themes', controls: 'panel-themes', label: 'Themes', ariaLabel: 'Themes', unsavedClass: '', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
	{ id: 'tab-bands', tab: 'bands', controls: 'panel-bands', label: 'Bands', ariaLabel: 'Bands', unsavedClass: '', ariaSelected: 'true', tabIndex: '0', panelClass: 'tab-panel' },
	{ id: 'tab-endpoints', tab: 'endpoints', controls: 'panel-endpoints', label: 'Endpoints', ariaLabel: 'Endpoints', unsavedClass: '', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
	{ id: 'tab-generation', tab: 'generation', controls: 'panel-generation', label: 'Generation', ariaLabel: 'Generation', unsavedClass: '', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
	{ id: 'tab-stream', tab: 'stream', controls: 'panel-stream', label: 'Stream Listener', ariaLabel: 'Stream Listener', unsavedClass: '', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' }
];

const initialData: PanelRendererData = {
	status: normalizeStatusView(),
	errors: [],
	streamUrl: location.origin + '/stream',
	streamHost: '',
	streamPort: '',
	activeTab: 'bands',
	tabs: initialTabs,
	textService: -1,
	textView: {
		serviceOptions: [],
		serviceDisabled: true,
		modelPath: '',
		levelPath: '',
		modelOptions: [],
		modelDisabled: true,
		levelDefault: { value: '', label: '', selected: true },
		levelOptions: [],
		levelDisabled: true,
		levelNote: '',
		inUseNote: '',
		cards: []
	},
	models: [],
	modelsLoading: false,
	modelsError: '',
	audioView: {
		audioCpp: false,
		modelOptions: [],
		modelDisabled: true
	},
	audioModels: [],
	audioModelsLoading: false,
	audioModelsError: '',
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
	question: { text: '', answer: '' },
	problems: [],
	listenText: 'Listen',
	noSavedBand: true
};

const m: Myopie = new Myopie( '#app', render, initialData );

// ────── Load & Poll ──────

// Monotonic poll generation: incremented when each poll starts, so a poll
// that settles late can detect that a newer one owns the view.
let _pollSeq: number = 0;

// The text settings as saved: the form edits its own copy.
let _savedText: PanelTextConfig;

// The identity of each saved theme, in the saved order.
let _savedThemes: string[] = [];

// `saved` is the tab whose Save asks for the load: it shows what the server
// answered, as every tab without unsaved changes does.
async function load( saved?: PanelTabId ): Promise<void> {
	try {
		const resp: Response = await fetch( '/api/config' );
		const cfg: PanelConfig = await resp.json() as PanelConfig;
		const previous: Undefinedable<PanelTextService> = _serviceInUse();
		for( const service of cfg.text.services ) {
			service.key = service.id as string;
		}
		const kept: PanelTabId[] = panelTabIds.filter( ( tab: PanelTabId ): boolean => tab !== saved && _unsaved( tab ) );
		const local: PanelConfig = m.get( 'config' ) as PanelConfig;
		const textService: number = m.get( 'textService' ) as number;
		const streamHost: string = m.get( 'streamHost' ) as string;
		const streamPort: string = m.get( 'streamPort' ) as string;
		_savedText = structuredClone( cfg.text );
		for( const theme of cfg.themes ) {
			theme.identity = _themeIdentity( theme.band, theme.themeKey );
		}
		_savedThemes = cfg.themes.map( ( theme: PanelTheme ): string => theme.identity as string );
		m.set( 'config', cfg, false );
		m.set( 'textService', cfg.text.services.findIndex( ( service: PanelTextService ): boolean => service.id === cfg.text.active ), false );
		m.set( 'streamHost', cfg.streamListen?.host ?? '', false );
		m.set( 'streamPort', cfg.streamListen?.port ?? '', false );
		// What the server answered is what every Save would send now.
		for( const tab of panelTabIds ) {
			_snapshots[ tab ] = _sendMark( tab );
		}
		if( kept.includes( 'themes' ) ) {
			cfg.themes = local.themes;
		}
		if( kept.includes( 'bands' ) ) {
			cfg.bands = local.bands;
		}
		if( kept.includes( 'endpoints' ) ) {
			cfg.audio = local.audio;
			cfg.text = local.text;
			m.set( 'textService', textService, false );
		}
		// A tab that shows the answer of the server takes the errors again.
		for( const tab of [ 'themes', 'endpoints' ] as const ) {
			if( !kept.includes( tab ) ) {
				_seenErrors[ tab ] = [];
			}
		}
		if( kept.includes( 'generation' ) ) {
			cfg.stationName = local.stationName;
			cfg.listen = local.listen;
			cfg.generation = local.generation;
		}
		if( kept.includes( 'stream' ) ) {
			m.set( 'streamHost', streamHost, false );
			m.set( 'streamPort', streamPort, false );
		}
		const current: Undefinedable<PanelTextService> = _serviceInUse();
		const changed: boolean = _endpointsActivated && _requestMark( previous ) !== _requestMark( current );
		if( changed && previous?.key !== current?.key ) {
			_textDiscovery.clear();
		}
		_rebuild();
		void _audioDiscovery.run();
		if( changed ) {
			void _textDiscovery.run();
		}
	} catch( error: unknown ) {
		console.error( 'Failed to load config' );
	}
}

// The nested now-playing object must carry every primitive the view reads:
// two string keys, the display strings, and the numeric song positions. A
// partial object is a malformed payload, never a partial live state.
function isPanelStatusCurrent( value: unknown ): value is PanelStatusCurrent {
	return isRecord( value ) &&
		'string' === typeof value.bandKey &&
		'string' === typeof value.themeKey &&
		'string' === typeof value.bandName &&
		'string' === typeof value.title &&
		isCountValue( value.index ) &&
		isCountValue( value.position );
}

// A play-count slot must carry its name and play count plus the four state
// flags the ribbons and switches bind; any missing or mistyped primitive
// invalidates the whole count entry.
function isPanelStatusSlot( value: unknown ): value is PanelStatusSlot {
	return isRecord( value ) &&
		'string' === typeof value.name &&
		isCountValue( value.plays ) &&
		'boolean' === typeof value.enabled &&
		'boolean' === typeof value.live &&
		'boolean' === typeof value.next &&
		'boolean' === typeof value.nextForced;
}

// A count entry needs its band identity primitives and every one of its
// slots valid; the optional language string is not part of the contract.
function isPanelStatusCount( value: unknown ): value is PanelStatusCount {
	return isRecord( value ) &&
		'string' === typeof value.bandKey &&
		'string' === typeof value.style &&
		Array.isArray( value.slots ) &&
		value.slots.every( isPanelStatusSlot );
}

function isPanelTextError( value: unknown ): value is PanelTextError {
	return isRecord( value ) && 'string' === typeof value.service && 'string' === typeof value.reason;
}

function isPanelThemeError( value: unknown ): value is PanelThemeError {
	return isRecord( value ) && 'string' === typeof value.band && 'string' === typeof value.themeKey && 'string' === typeof value.reason;
}

// Parsed /api/status JSON is untrusted: only a payload carrying the runtime
// shape the normalizer and _refreshPlays consume — the array/counts structure
// plus the primitive fields the view reads, validated recursively down to
// every nested `current` value and count slot — may pass as a status. Anything
// else is a failed poll, exactly like a rejected fetch or a non-OK response.
function isPanelStatus( value: unknown ): value is PanelStatus {
	return isRecord( value ) &&
		Array.isArray( value.counts ) &&
		value.counts.every( isPanelStatusCount ) &&
		'boolean' === typeof value.onAir &&
		isCountValue( value.listeners ) &&
		isCountValue( value.readyCount ) &&
		isCountValue( value.totalPlays ) &&
		'boolean' === typeof value.generating &&
		( !value.textApi || 'string' === typeof value.textApi ) &&
		( !value.textService || 'string' === typeof value.textService ) &&
		Array.isArray( value.textErrors ) && value.textErrors.every( isPanelTextError ) &&
		Array.isArray( value.themeErrors ) && value.themeErrors.every( isPanelThemeError ) &&
		( !value.audioError || 'string' === typeof value.audioError ) &&
		( !value.current || isPanelStatusCurrent( value.current ) );
}

function _themeIdentity( band: string, themeKey: Undefinedable<string> ): string {
	return JSON.stringify( [ band, themeKey ] );
}

// The errors of the last applied poll, by the tab of what they turn off.
const _seenErrors: Record<'themes' | 'endpoints', string[]> = { themes: [], endpoints: [] };

// The daemon turns off what failed. Each error does it once, so that the person
// can turn the entry on again: in the panel and in what the Save of the tab
// would have sent right after the load. `locate` gives the entry of the panel
// and its position among the saved ones.
function _applyErrors<T>( tab: 'themes' | 'endpoints', errors: T[], locate: ( error: T ) => [ Undefinedable<{ enabled: boolean }>, number ] ): void {
	const marks: string[] = errors.map( ( error: T ): string => JSON.stringify( error ) );
	errors.forEach( ( error: T, index: number ): void => {
		if( !_seenErrors[ tab ].includes( marks[ index ] ) ) {
			const [ entry, saved ] = locate( error );
			if( entry ) {
				entry.enabled = false;
			}
			if( -1 !== saved ) {
				_snapshotTurnedOff( tab, saved );
			}
		}
	} );
	_seenErrors[ tab ] = marks;
}

function _applyStatusErrors( status: PanelStatus ): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	_applyErrors( 'endpoints', status.textErrors, ( error: PanelTextError ): [ Undefinedable<PanelTextService>, number ] => [
		cfg.text.services.find( ( entry: PanelTextService ): boolean => entry.id === error.service ),
		_savedText.services.findIndex( ( entry: PanelTextService ): boolean => entry.id === error.service )
	] );
	_applyErrors( 'themes', status.themeErrors, ( error: PanelThemeError ): [ Undefinedable<PanelTheme>, number ] => {
		const identity: string = _themeIdentity( error.band, error.themeKey );
		return [ cfg.themes.find( ( theme: PanelTheme ): boolean => theme.identity === identity ), _savedThemes.indexOf( identity ) ];
	} );
}

async function poll(): Promise<void> {
	const seq: number = ++_pollSeq;
	let status: Undefinedable<PanelStatus>;
	let failed: boolean = false;
	try {
		const resp: Response = await fetch( '/api/status' );
		if( resp.ok ) {
			const data: unknown = await resp.json();
			if( isPanelStatus( data ) ) {
				status = data;
			} else {
				failed = true;
			}
		} else {
			failed = true;
		}
	} catch( error: unknown ) {
		failed = true;
	}
	// Only the latest started poll may apply: a poll that settles after a
	// newer one started is stale and may apply neither its status nor the
	// off-air defaults, refresh plays, log a failure, or render.
	if( seq === _pollSeq ) {
		// Any failed poll path — non-OK response, rejected fetch, malformed
		// JSON or a schema-invalid payload — keeps the off-air defaults, so
		// stale live metadata never remains on screen.
		if( failed ) {
			console.error( 'Failed to poll status' );
		}
		m.set( 'status', normalizeStatusView( status ), false );
		_lastStatus = status;
		if( m.get( 'config' ) ) {
			// A failed poll says nothing about the errors: the marks stay
			if( status ) {
				_applyStatusErrors( status );
			}
			_refreshPlays();
			_decorateText();
			_markTabs();
		}
		_decorateProblems();
		m.render();
	}
}

// ────── Problems ──────

// The status of the latest poll, undefined after a failed one.
let _lastStatus: Undefinedable<PanelStatus>;

// What the status rail reports: each entry opens its tab.
function _decorateProblems(): void {
	const status: Undefinedable<PanelStatus> = _lastStatus;
	const problems: PanelProblem[] = [];
	const report: ( text: string, action?: PanelProblem[ 'action' ] ) => void = ( text: string, action: PanelProblem[ 'action' ] = 'openEndpoints' ): void => {
		problems.push( { text: text, action: action } );
	};
	if( status ) {
		if( status.audioError ) {
			report( 'Audio: ' + status.audioError );
		}
		for( const error of status.textErrors ) {
			const service: Undefinedable<PanelTextService> = _savedText?.services.find( ( entry: PanelTextService ): boolean => entry.id === error.service );
			report( `${ service ? serviceName( service ) : error.service } is off: ${ error.reason }` );
		}
		if( !status.textService && 0 === status.textErrors.length ) {
			report( 'No text service in use' );
		}
		// One entry for all the themes that are off, with the latest reason.
		const themes: PanelTheme[] = ( m.get( 'config' ) as Undefinedable<PanelConfig> )?.themes ?? [];
		const rows: number[] = status.themeErrors.map( ( error: PanelThemeError ): number => {
			const identity: string = _themeIdentity( error.band, error.themeKey );
			return themes.findIndex( ( theme: PanelTheme ): boolean => theme.identity === identity );
		} );
		const shown: number[] = rows.filter( ( row: number ): boolean => -1 !== row );
		if( 0 < shown.length ) {
			const reason: string = status.themeErrors[ rows.lastIndexOf( shown[ shown.length - 1 ] ) ].reason;
			const numbers: string = shown.toSorted( ( a: number, b: number ): number => a - b ).map( ( row: number ): number => row + 1 ).join( ', ' );
			report( `${ 1 === shown.length ? `Theme ${ numbers } is` : `Themes ${ numbers } are` } off: ${ reason }`, 'openThemes' );
		}
	}
	m.set( 'problems', problems, false );
}

// ────── Decorate ──────

function _savedBands( cfg: PanelConfig ): PanelBand[] {
	return cfg.bands.filter( ( band: PanelBand ): boolean => Boolean( band.bandKey ) );
}

function _decorate(): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	const savedBands: PanelBand[] = _savedBands( cfg );
	m.set( 'noSavedBand', 0 === savedBands.length, false );

	cfg.themes.forEach( ( theme: PanelTheme, iL1: number ): void => {
		theme.options = savedBands.map( ( b: PanelBand ): PanelThemeOption => ( {
			value: b.bandKey as string,
			label: b.name || b.style || ( 'Band ' + ( b.bandKey as string ).substring( 0, 8 ) ),
			selected: b.bandKey === theme.band
		} ) );
		theme.audioDurationPlaceholder = cfg.generation.audioDuration;
		theme.moveUpDisabled = 0 === iL1;
		theme.moveDownDisabled = iL1 === cfg.themes.length - 1;
	} );

	// Mark bands without bandKey as new
	cfg.bands.forEach( ( band: PanelBand, iL1: number ): void => {
		band.isNew = !band.bandKey;
		band.cardClass = band.isNew ? 'band-card band-new' : 'band-card';
		band.moveUpDisabled = 0 === iL1;
		band.moveDownDisabled = iL1 === cfg.bands.length - 1;
	} );

	_refreshPlays();
}

// ────── Rebuild & Sync ──────

let _tabInitDone: boolean = false;

function _rebuild(): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	// A pending Endpoints activation made before config existed must
	// discover now — check before the first-config default tab reset.
	_discoverEndpointsOnce();
	if( !_tabInitDone ) {
		m.set( 'activeTab', 0 < cfg.bands.length ? 'themes' : 'bands', false );
		_tabInitDone = true;
	}
	_applyTabState( activePanelTabId( m ) );
	_decorate();

	const sl: Undefinedable<PanelListenConfig> = cfg.streamListen;
	let streamUrl: string;
	if( sl?.port ) {
		streamUrl = location.protocol + '//' + location.hostname + ':' + sl.port + '/stream';
	} else {
		streamUrl = location.origin + '/stream';
	}
	m.set( 'streamUrl', streamUrl, false );
	_decorateText();
	_decorateAudio();
	_decorateProblems();
	_markTabs();
	m.render();
}

function _refreshPlays(): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	const status: StatusView = m.get( 'status' ) as StatusView;

	for( const theme of cfg.themes ) {
		const slot: PanelSlot = _lookupSlot( theme, cfg, status );
		theme.plays = slot.plays;
		theme.ribbonLive = slot.live;
		theme.ribbonNext = slot.next;
		theme.songIndex = slot.plays + 1;
		const error: Undefinedable<PanelThemeError> = status.themeErrors.find( ( entry: PanelThemeError ): boolean => theme.identity === _themeIdentity( entry.band, entry.themeKey ) );
		theme.errorNote = error && !theme.enabled ? 'Disabled after an error: ' + error.reason : '';
		theme.enabledClass = theme.enabled ? 'switch on' : 'switch';
		theme.ariaPressed = theme.enabled ? 'true' : 'false';
		theme.nextBtnClass = slot.nextForced ? 'pure-button next-btn active' : 'pure-button next-btn';
		theme.nextAriaPressed = slot.nextForced ? 'true' : 'false';
	}

	m.set( 'config', cfg, false );
}

// The name the status counts give to the slot of a theme.
function _themeName( theme: PanelTheme ): string {
	return theme.prompt?.trim() ? theme.prompt : '[instrumental]';
}

function _lookupSlot( theme: PanelTheme, cfg: PanelConfig, status: StatusView ): PanelSlot {
	const band: Undefinedable<PanelBand> = cfg.bands.find( ( b: PanelBand ): boolean => b.bandKey === theme.band );
	const match: Undefinedable<PanelStatusCount> = status.counts.find( ( c: PanelStatusCount ): boolean => c.bandKey === band?.bandKey );
	return match?.slots.find( ( s: PanelStatusSlot ): boolean => s.name === _themeName( theme ) ) ?? { plays: 0, live: false, next: false, nextForced: false };
}

// ────── Tabs ──────

let _endpointsActivated: boolean = false;

// The one-time Endpoints discovery latch is consumed only when a discovery
// can actually run: config present and Endpoints the active tab. Activating
// Endpoints while config is still missing keeps the latch pending, so the
// discovery happens once the config arrives (see the _rebuild call site).
function _discoverEndpointsOnce(): void {
	if( !_endpointsActivated ) {
		const cfg: Undefinedable<PanelConfig> = m.get( 'config' ) as Undefinedable<PanelConfig>;
		const current: PanelTabId = activePanelTabId( m );
		if( cfg && 'endpoints' === current ) {
			_endpointsActivated = true;
			void _textDiscovery.run();
		}
	}
}

function _applyTabState( tab: PanelTabId ): void {
	const currentTabs: PanelTab[] = ( m.get( 'tabs' ) as PanelTab[] ).map( ( entry: PanelTab ): PanelTab => {
		const active: boolean = entry.tab === tab;
		return {
			...entry,
			ariaSelected: active ? 'true' : 'false',
			tabIndex: active ? '0' : '-1',
			panelClass: active ? 'tab-panel' : 'tab-panel hidden'
		};
	} );
	m.set( 'tabs', currentTabs, false );
}

function _activateTab( tab: PanelTabId, focus: boolean ): void {
	const current: PanelTabId = activePanelTabId( m );
	if( tab !== current ) {
		m.set( 'activeTab', tab, false );
		_applyTabState( tab );
		m.render();
	}
	if( focus ) {
		_focusTab( tab );
	}
	if( 'endpoints' === tab ) {
		_discoverEndpointsOnce();
	}
}

function _focusTab( tab: PanelTabId ): void {
	document.querySelector<HTMLElement>( '[data-tab="' + tab + '"]' )?.focus();
}

// ────── Saving State ──────

function _setSaving( name: SaveName, value: boolean ): void {
	m.set( 'saving' + name, value, false );
	m.set( 'saving' + name + 'Aria', value ? 'true' : 'false', false );
}

// ────── API keys ──────

// The server keeps saved keys to itself and reports them as apiKeySet: an
// empty field next to a saved key is left out of the request, which keeps it.
function _submittedKey( endpoint: PanelAudioConfig | PanelTextService ): Undefinedable<string> {
	return endpoint.apiKeySet && !endpoint.apiKey ? undefined : endpoint.apiKey;
}

function removeAudioKey(): void {
	m.set( 'config/audio/apiKey', '', false );
	m.set( 'config/audio/apiKeySet', false, false );
	_audioDiscovery.schedule();
	_renderAudio();
}

// ────── Text services ──────

let _newServiceCount: number = 0;

function _serviceInUse(): Undefinedable<PanelTextService> {
	const cfg: Undefinedable<PanelConfig> = m.get( 'config' ) as Undefinedable<PanelConfig>;
	return cfg?.text?.services[ m.get( 'textService' ) as number ];
}

// What a request to a service depends on: a reply applies only while the
// service in use still has the same mark.
function _requestMark( service: Undefinedable<PanelTextService> ): string {
	return JSON.stringify( [ service?.key, service?.type, service?.url, service?.apiKey, service?.apiKeySet ] );
}

function _discoveryBody( service: PanelTextService ): Record<string, unknown> {
	return { id: service.id, type: service.type, url: service.url, apiKey: _submittedKey( service ) };
}

function _decorateText(): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	const index: number = m.get( 'textService' ) as number;
	const inUse: Undefinedable<PanelTextService> = cfg.text.services[ index ];
	const status: StatusView = m.get( 'status' ) as StatusView;
	const used: Undefinedable<PanelTextService> = status.textService === _savedText.active ? undefined : _savedText.services.find( ( entry: PanelTextService ): boolean => entry.id === status.textService );
	const models: TextModel[] = m.get( 'models' ) as TextModel[];
	const model: string = inUse?.model ?? '';
	const ids: string[] = models.map( ( entry: TextModel ): string => entry.id );
	// A configured model outside the list stays visible and selected.
	if( '' !== model && !ids.includes( model ) ) {
		ids.push( model );
	}
	const choices: LevelChoices = levelChoices( models.find( ( entry: TextModel ): boolean => entry.id === model ), inUse?.reasoningEffort ?? '' );
	const path: string = inUse ? 'config/text/services/' + index : '';
	const view: TextView = {
		serviceOptions: cfg.text.services.map( ( service: PanelTextService ): LevelOption => ( {
			value: service.key,
			label: ( service.enabled ? '' : '(disabled) ' ) + serviceName( service ),
			selected: service === inUse
		} ) ),
		serviceDisabled: !inUse,
		modelPath: path && path + '/model',
		levelPath: path && path + '/reasoningEffort',
		modelOptions: ids.map( ( id: string ): LevelOption => ( { value: id, label: id, selected: id === model } ) ),
		modelDisabled: !inUse || true === m.get( 'modelsLoading' ),
		// The first choice is the model default, whose value is empty.
		levelDefault: choices.options[ 0 ],
		levelOptions: choices.options.slice( 1 ),
		levelDisabled: !inUse || choices.disabled,
		levelNote: inUse ? choices.note : '',
		inUseNote: used ? `In use now: ${ serviceName( used ) } (${ used.model })` : '',
		cards: cfg.text.services.map( ( service: PanelTextService ): PanelServiceCard => {
			const label: string = serviceName( service );
			const error: Undefinedable<PanelTextError> = status.textErrors.find( ( entry: PanelTextError ): boolean => entry.service === service.id );
			return {
				key: service.key,
				enabled: service.enabled,
				errorNote: error && !service.enabled ? 'Disabled after an error: ' + error.reason : '',
				name: service.name,
				namePlaceholder: serviceName( { ...service, name: '' } ),
				type: service.type,
				url: service.url,
				apiKeySet: service.apiKeySet,
				sessionHeader: true === service.sessionHeader,
				typeOptions: Object.entries( textTypeLabels ).map( ( [ value, text ]: [ string, string ] ): LevelOption => ( { value: value, label: text, selected: value === service.type } ) ),
				removeLabel: 'Remove service ' + label,
				removeKeyLabel: 'Remove key of ' + label
			};
		} )
	};
	m.set( 'textView', view, false );
}

function _renderText(): void {
	_decorateText();
	_markTabs();
	m.render();
}

// Puts another service in use: its remembered model and level show at once and
// its model list is loaded.
function _useService( index: number ): void {
	m.set( 'textService', index, false );
	_textDiscovery.clear();
	_renderText();
	void _textDiscovery.run();
}

function addService(): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	_newServiceCount++;
	cfg.text.services.push( { key: 'new-' + _newServiceCount, enabled: true, name: '', type: 'openai', url: '', model: '', apiKeySet: false } );
	if( 1 === cfg.text.services.length ) {
		_useService( 0 );
	} else {
		_renderText();
	}
}

function removeService( idx: number ): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	const inUse: number = m.get( 'textService' ) as number;
	cfg.text.services.splice( idx, 1 );
	if( idx === inUse ) {
		_useService( 0 < cfg.text.services.length ? 0 : -1 );
	} else {
		m.set( 'textService', idx < inUse ? inUse - 1 : inUse, false );
		_renderText();
	}
}

function removeServiceKey( idx: number ): void {
	const service: PanelTextService = ( m.get( 'config' ) as PanelConfig ).text.services[ idx ];
	service.apiKey = '';
	service.apiKeySet = false;
	if( idx === m.get( 'textService' ) ) {
		_textDiscovery.schedule();
	}
	_renderText();
}

// A field of a service card; `committed` is true for the change event.
function _editService( idx: number, field: string, value: string | boolean, committed: boolean ): void {
	const values: Record<string, unknown> = ( m.get( 'config' ) as PanelConfig ).text.services[ idx ] as unknown as Record<string, unknown>;
	const changed: boolean = value !== ( values[ field ] ?? '' );
	const inUse: boolean = idx === m.get( 'textService' );
	values[ field ] = value;
	if( changed && 'type' === field && inUse ) {
		_textDiscovery.clear();
	}
	// A key is complete once its field is left; an address and a type
	// apply as they change.
	if( inUse && ( ( changed && ( 'url' === field || 'type' === field ) ) || ( committed && 'apiKey' === field ) ) ) {
		_textDiscovery.schedule();
	}
	_renderText();
}

// A level outside the declared list of the model becomes the model default.
function _dropUnlistedLevel( service: PanelTextService, model: Undefinedable<TextModel> ): void {
	if( model?.levels && service.reasoningEffort && !model.levels.includes( service.reasoningEffort ) ) {
		service.reasoningEffort = '';
	}
}

function _chooseModel(): void {
	const service: PanelTextService = _serviceInUse() as PanelTextService;
	_dropUnlistedLevel( service, ( m.get( 'models' ) as TextModel[] ).find( ( entry: TextModel ): boolean => entry.id === service.model ) );
	_renderText();
	void requestLevels( true );
}

// ────── Model discovery ──────

interface Discovery {
	clear: () => void;
	schedule: () => void;
	run: () => Promise<void>;
}

function _send( method: 'POST' | 'PUT', url: string, body: Record<string, unknown> ): Promise<Response> {
	return fetch( url, { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify( body ) } );
}

// The model list of a server, held in the data keys `name`, `nameLoading` and
// `nameError`. `body` is the request, undefined while the server cannot be asked;
// `mark` is what the request depends on: a reply applies only while it holds.
function _discovery( name: 'models' | 'audioModels', url: string, body: () => Undefinedable<Record<string, unknown>>, mark: () => string, apply: ( data: unknown ) => void, render: () => void ): Discovery {
	let timer: Undefinedable<ReturnType<typeof setTimeout>>;
	let lastToken: number = 0;

	// Empties the model list and discards any discovery in flight or pending.
	const clear: () => void = (): void => {
		lastToken++;
		clearTimeout( timer );
		m.set( name, [], false );
		m.set( name + 'Loading', false, false );
		m.set( name + 'Error', '', false );
	};

	const run: () => Promise<void> = async (): Promise<void> => {
		const request: Undefinedable<Record<string, unknown>> = body();
		if( !request ) {
			clear();
			render();
		} else {
			lastToken++;
			const token: number = lastToken;
			const asked: string = mark();
			const current: () => boolean = (): boolean => token === lastToken && asked === mark();
			m.set( name + 'Loading', true, false );
			m.set( name + 'Error', '', false );
			render();

			try {
				const resp: Response = await _send( 'POST', url, request );
				const data: unknown = await resp.json();
				if( current() ) {
					if( resp.ok ) {
						apply( data );
					} else {
						// Fixed generic message; a failed discovery keeps the prior
						// model options and the visible selection.
						m.set( name + 'Error', 'Model discovery failed', false );
					}
				}
			} catch( error: unknown ) {
				if( current() ) {
					m.set( name + 'Error', 'Model discovery failed', false );
				}
			} finally {
				if( token === lastToken ) {
					m.set( name + 'Loading', false, false );
				}
				render();
			}
		}
	};

	const schedule: () => void = (): void => {
		// Changing the endpoint invalidates any in-flight discovery response
		// immediately, before this debounce fires.
		lastToken++;
		clearTimeout( timer );
		timer = setTimeout( (): void => {
			void run();
		}, 400 );
	};

	return { clear: clear, schedule: schedule, run: run };
}

const _textDiscovery: Discovery = _discovery(
	'models',
	'/api/text/models',
	(): Undefinedable<Record<string, unknown>> => {
		// A service is ready to be asked once it has an address.
		const service: Undefinedable<PanelTextService> = _serviceInUse();
		return service?.url.trim() ? _discoveryBody( service ) : undefined;
	},
	(): string => _requestMark( _serviceInUse() ),
	( data: unknown ): void => {
		const list: TextModel[] = parseModels( data );
		const inUse: PanelTextService = _serviceInUse() as PanelTextService;
		m.set( 'models', list, false );
		// A current model absent from the discovered list is cleared in the panel only
		if( inUse.model && 0 < list.length && !list.some( ( entry: TextModel ): boolean => entry.id === inUse.model ) ) {
			inUse.model = '';
		}
		void requestLevels( false );
	},
	_renderText
);

// ────── Audio models ──────

function _audioConfig(): PanelAudioConfig {
	return ( m.get( 'config' ) as PanelConfig ).audio;
}

function _parseAudioModels( payload: unknown ): AudioModel[] {
	const models: unknown = isRecord( payload ) ? payload.models : undefined;
	return Array.isArray( models ) ? models.filter( ( item: unknown ): item is AudioModel => isRecord( item ) && 'string' === typeof item.id ) : [];
}

function _decorateAudio(): void {
	const audio: PanelAudioConfig = _audioConfig();
	const models: AudioModel[] = m.get( 'audioModels' ) as AudioModel[];
	const ids: string[] = models.map( ( entry: AudioModel ): string => entry.id );
	// A configured model outside the list stays visible and selected.
	if( audio.model && !ids.includes( audio.model ) ) {
		ids.push( audio.model );
	}
	const audioCpp: boolean = 'audio.cpp' === audio.api;
	const view: AudioView = {
		audioCpp: audioCpp,
		modelOptions: ids.map( ( id: string ): LevelOption => ( { value: id, label: id, selected: id === audio.model } ) ),
		modelDisabled: true === m.get( 'audioModelsLoading' )
	};
	m.set( 'audioView', view, false );
}

function _renderAudio(): void {
	_decorateAudio();
	_markTabs();
	m.render();
}

const _audioDiscovery: Discovery = _discovery(
	'audioModels',
	'/api/audio/models',
	(): Undefinedable<Record<string, unknown>> => {
		const audio: PanelAudioConfig = _audioConfig();
		return 'audio.cpp' === audio.api && audio.url.trim() ? { url: audio.url, apiKey: _submittedKey( audio ) } : undefined;
	},
	(): string => {
		const audio: PanelAudioConfig = _audioConfig();
		return JSON.stringify( [ audio.api, audio.url, audio.apiKey, audio.apiKeySet ] );
	},
	( data: unknown ): void => {
		m.set( 'audioModels', _parseAudioModels( data ), false );
	},
	_renderAudio
);

// The model list follows API, address and key; a key is complete once its
// field is left.
function _editAudio( path: string, changed: boolean, committed: boolean ): void {
	if( ( changed && ( path.endsWith( '/url' ) || path.endsWith( '/api' ) ) ) || ( committed && path.endsWith( '/apiKey' ) ) ) {
		_audioDiscovery.schedule();
	}
	_renderAudio();
}

// ────── Text levels ──────

// Asks for the levels of the model in use when its list entry declares none.
// `chosen` is true when the person picked that model: a level outside the list
// received then becomes the model default.
async function requestLevels( chosen: boolean ): Promise<void> {
	const service: Undefinedable<PanelTextService> = _serviceInUse();
	const entry: Undefinedable<TextModel> = ( m.get( 'models' ) as TextModel[] ).find( ( item: TextModel ): boolean => item.id === service?.model );
	if( service && entry && !entry.levels ) {
		const mark: string = _requestMark( service );
		try {
			const resp: Response = await _send( 'POST', '/api/text/levels', { ..._discoveryBody( service ), model: entry.id } );
			const levels: ModelLevels = parseLevels( await resp.json() );
			const inUse: Undefinedable<PanelTextService> = _serviceInUse();
			const target: Undefinedable<TextModel> = ( m.get( 'models' ) as TextModel[] ).find( ( item: TextModel ): boolean => item.id === entry.id );
			if( resp.ok && mark === _requestMark( inUse ) && entry.id === inUse?.model && target ) {
				Object.assign( target, levels );
				if( chosen ) {
					_dropUnlistedLevel( inUse, target );
				}
				_renderText();
			}
		} catch( error: unknown ) {
			// The model keeps the standard list.
			console.error( 'Failed to load thinking levels' );
		}
	}
}

// ────── Save ──────

// What the Save of each tab sends.
const _bodies: Record<PanelTabId, () => Record<string, unknown>> = {
	themes: (): Record<string, unknown> => ( {
		themes: ( m.get( 'config' ) as PanelConfig ).themes.map( ( t: PanelTheme ): Record<string, unknown> => {
			const entry: Record<string, unknown> = { band: t.band, prompt: t.prompt, enabled: t.enabled };
			if( t.audioDuration ) {
				entry.audioDuration = Number( t.audioDuration );
			}
			return entry;
		} )
	} ),
	bands: (): Record<string, unknown> => ( {
		bands: ( m.get( 'config' ) as PanelConfig ).bands.map( ( b: PanelBand ): Record<string, unknown> => ( {
			bandKey: b.bandKey,
			name: b.name,
			style: b.style,
			description: b.description,
			language: b.language
		} ) )
	} ),
	endpoints: (): Record<string, unknown> => {
		const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
		const inUse: Undefinedable<PanelTextService> = _serviceInUse();
		return {
			audio: { ...cfg.audio, apiKey: _submittedKey( cfg.audio ) },
			text: {
				// A new entry has no id yet: its position names it.
				active: inUse ? inUse.id ?? m.get( 'textService' ) : '',
				services: cfg.text.services.map( ( service: PanelTextService ): Record<string, unknown> => ( {
					id: service.id,
					enabled: service.enabled,
					name: service.name,
					type: service.type,
					url: service.url,
					apiKey: _submittedKey( service ),
					model: service.model,
					reasoningEffort: service.reasoningEffort || undefined,
					sessionHeader: service.sessionHeader || undefined
				} ) )
			}
		};
	},
	generation: (): Record<string, unknown> => {
		const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
		return {
			stationName: cfg.stationName,
			listen: cfg.listen,
			generation: {
				audioDuration: cfg.generation.audioDuration,
				inferenceSteps: cfg.generation.inferenceSteps && Number( cfg.generation.inferenceSteps ),
				quality: cfg.generation.quality && Number( cfg.generation.quality ),
				lookahead: cfg.generation.lookahead,
				disableRejectedThemes: true === cfg.generation.disableRejectedThemes
			}
		};
	},
	stream: (): Record<string, unknown> => {
		const host: string = m.get( 'streamHost' ) as string;
		const port: string = m.get( 'streamPort' ) as string;
		return { streamListen: ( '' !== host && '' !== port ) ? { host: host, port: Number( port ) } : null };
	}
};

async function _save( name: SaveName, url: string ): Promise<void> {
	const tab: PanelTabId = name.toLowerCase() as PanelTabId;
	const payload: Record<string, unknown> = _bodies[ tab ]();
	m.set( 'errors', [] );
	_setSaving( name, true );
	m.render();

	try {
		const resp: Response = await _send( 'PUT', url, payload );
		if( resp.ok ) {
			// Reload config to pick up generated styles/names and ids
			await load( tab );
		} else {
			const data: unknown = await resp.json();
			m.set( 'errors', apiErrorMessages( data, saveErrorMessages[ name ] ) );
		}
	} catch( error: unknown ) {
		m.set( 'errors', [ saveErrorMessages[ name ] ] );
	} finally {
		_setSaving( name, false );
		m.render();
	}
}

// ────── Unsaved changes ──────

// What the Save of each tab would have sent right after the last load.
const _snapshots: Partial<Record<PanelTabId, string>> = {};

// A body as a text to compare. An empty text stands for an absent one; the
// saved API keys of the services tell a removed key from a kept one.
function _sendMark( tab: PanelTabId ): string {
	const keys: Undefinedable<boolean[]> = 'endpoints' === tab ? ( m.get( 'config' ) as PanelConfig ).text.services.map( ( service: PanelTextService ): boolean => service.apiKeySet ) : undefined;
	return JSON.stringify( [ _bodies[ tab ](), keys ], ( _key: string, value: unknown ): unknown => '' === value ? undefined : value );
}

function _unsaved( tab: PanelTabId ): boolean {
	return !!_snapshots[ tab ] && _snapshots[ tab ] !== _sendMark( tab );
}

// What the daemon turned off is off in the saved settings too.
function _snapshotTurnedOff( tab: 'themes' | 'endpoints', index: number ): void {
	const snapshot: [ { themes?: PanelTheme[]; text?: PanelTextConfig }, unknown ] = JSON.parse( _snapshots[ tab ] as string );
	const entries: Array<{ enabled: boolean }> = snapshot[ 0 ].themes ?? ( snapshot[ 0 ].text as PanelTextConfig ).services;
	entries[ index ].enabled = false;
	_snapshots[ tab ] = JSON.stringify( snapshot );
}

// Brings the marks of the tabs up to date; true when one of them changed.
function _markTabs(): boolean {
	const stale: PanelTab[] = ( m.get( 'tabs' ) as PanelTab[] ).filter( ( entry: PanelTab ): boolean => _unsaved( entry.tab ) === ( '' === entry.unsavedClass ) );
	for( const entry of stale ) {
		const unsaved: boolean = '' === entry.unsavedClass;
		entry.unsavedClass = unsaved ? 'unsaved' : '';
		entry.ariaLabel = unsaved ? entry.label + ', unsaved changes' : entry.label;
	}
	return 0 < stale.length;
}

// Renders after an edit only when a mark changed.
function _renderMarks(): void {
	if( _markTabs() ) {
		m.render();
	}
}

window.addEventListener( 'beforeunload', ( e: BeforeUnloadEvent ): void => {
	if( panelTabIds.some( _unsaved ) ) {
		e.preventDefault();
		e.returnValue = '';
	}
} );

// ────── Questions ──────

// The function of the open question.
let _onYes: () => void;

// Asks beside the button. Hiding first moves an open question to this button.
function _ask( button: HTMLElement, text: string, answer: string, onYes: () => void ): void {
	_onYes = onYes;
	m.set( 'question', { text: text, answer: answer }, false );
	m.render();
	const question: HTMLElement = document.getElementById( 'question' ) as HTMLElement;
	question.hidePopover();
	question.showPopover( { source: button } );
}

function answerYes(): void {
	( document.getElementById( 'question' ) as HTMLElement ).hidePopover();
	_onYes();
}

// ────── Band Management ──────

function addBand(): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	cfg.bands = [ ...cfg.bands, { style: '', name: '', description: '', language: 'en' } ];
	m.set( 'config', cfg );
	_activateTab( 'bands', false );
	_rebuild();
}

function removeBand( idx: number, button: HTMLElement ): void {
	const band: PanelBand = ( m.get( 'config' ) as PanelConfig ).bands[ idx ];
	_ask( button, 'Remove this band and all its themes?', 'Remove', (): void => {
		const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
		// A saved band is found by its key, a new one by itself.
		cfg.bands = cfg.bands.filter( ( entry: PanelBand ): boolean => band.bandKey ? entry.bandKey !== band.bandKey : entry !== band );

		// Remove themes for this band
		if( band.bandKey ) {
			cfg.themes = cfg.themes.filter( ( t: PanelTheme ): boolean => t.band !== band.bandKey );
		}

		m.set( 'config', cfg );
		if( 0 === cfg.bands.length ) {
			_activateTab( 'bands', false );
		}
		_rebuild();
	} );
}

// ────── Theme Management ──────

function addTheme(): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	// The button is disabled while no band is saved.
	cfg.themes = [ ...cfg.themes, { band: _savedBands( cfg )[ 0 ].bandKey as string, prompt: '', enabled: true } ];
	m.set( 'config', cfg );
	_rebuild();
}

function removeTheme( idx: number ): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	cfg.themes = cfg.themes.filter( ( _theme: PanelTheme, iL1: number ): boolean => iL1 !== idx );
	m.set( 'config', cfg );
	_rebuild();
}

function toggleTheme( idx: number ): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	cfg.themes[ idx ].enabled = !cfg.themes[ idx ].enabled;
	m.set( 'config', cfg );
	_decorate();
	m.render();
}

// ────── Reset Play Counters ──────

async function _postAndPoll( url: string, body: Record<string, unknown>, failure: string ): Promise<void> {
	try {
		const resp: Response = await _send( 'POST', url, body );
		if( resp.ok ) {
			await poll();
		} else {
			console.error( failure );
		}
	} catch( error: unknown ) {
		console.error( failure );
	}
}

function resetTheme( idx: number, button: HTMLElement ): void {
	const theme: PanelTheme = ( m.get( 'config' ) as PanelConfig ).themes[ idx ];
	const body: Record<string, unknown> = { band: theme.band, theme: theme.prompt || '' };
	_ask( button, `Reset play counter for "${ _themeName( theme ) }"?`, 'Reset', (): void => {
		void _postAndPoll( '/api/reset', body, 'Reset failed' );
	} );
}

function setNext( idx: number ): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	const theme: PanelTheme = cfg.themes[ idx ];
	const slot: PanelSlot = _lookupSlot( theme, cfg, m.get( 'status' ) as StatusView );
	void _postAndPoll( '/api/next', slot.nextForced ? {} : { band: theme.band, theme: theme.prompt || '' }, 'Set next failed' );
}

function resetAll( _idx: number, button: HTMLElement ): void {
	_ask( button, 'Reset all play counters?', 'Reset', (): void => {
		void _postAndPoll( '/api/reset', {}, 'Reset failed' );
	} );
}

function resetTotalPlays( _idx: number, button: HTMLElement ): void {
	_ask( button, 'Reset songs played counter?', 'Reset', (): void => {
		void _postAndPoll( '/api/totalplays/reset', {}, 'Reset failed' );
	} );
}

// ────── Drag to Reorder ──────

let _dragSourceIdx: Undefinedable<number>;

function _onDragStart( e: DragEvent ): void {
	const target: HTMLElement = e.target as HTMLElement;
	const handle: Nullable<HTMLElement> = target.closest( '[data-drag-handle]' );
	if( handle ) {
		const row: Nullable<HTMLElement> = handle.closest( '[data-idx]' );
		if( row ) {
			_dragSourceIdx = Number( row.dataset.idx );
			if( e.dataTransfer ) {
				e.dataTransfer.effectAllowed = 'move';
				e.dataTransfer.setData( 'text/plain', String( _dragSourceIdx ) );
			}
		}
	}
}

function _onDragOver( e: DragEvent ): void {
	const target: HTMLElement = e.target as HTMLElement;
	const row: Nullable<HTMLElement> = target.closest( '[data-idx]' );
	if( row ) {
		e.preventDefault();
	}
}

function _move( items: Array<PanelTheme | PanelBand>, from: number, to: number ): void {
	items.splice( to, 0, ...items.splice( from, 1 ) );
	m.set( 'config', m.get( 'config' ) );
	_decorate();
	// The problems number the themes by their row.
	_decorateProblems();
	m.render();
}

function _onDrop( e: DragEvent ): void {
	const target: HTMLElement = e.target as HTMLElement;
	const row: Nullable<HTMLElement> = target.closest( '[data-idx]' );
	if( row ) {
		const targetIdx: number = Number( row.dataset.idx );
		if( undefined !== _dragSourceIdx && _dragSourceIdx !== targetIdx ) {
			_move( ( m.get( 'config' ) as PanelConfig ).themes, _dragSourceIdx, targetIdx );
			_dragSourceIdx = undefined;
			_renderMarks();
		}
	}
}

function _onDragEnd(): void {
	_dragSourceIdx = undefined;
}

// ────── Keyboard Reorder ──────

function moveRow( idx: number, direction: number, coll: 'bands' | 'themes' ): void {
	_move( ( m.get( 'config' ) as PanelConfig )[ coll ], idx, idx + direction );
}

// ────── Event Binding ──────

function _inputValue( target: HTMLElement ): string | number | boolean {
	const input: HTMLInputElement = target as HTMLInputElement;
	let returnValue: string | number | boolean = input.value;
	if( 'checkbox' === input.type ) {
		returnValue = input.checked;
	} else if( 'number' === input.type && '' !== input.value ) {
		returnValue = Number( input.value );
	}
	return returnValue;
}

// Both form events update the state; a second event carrying the same value
// leaves it as it is.
function _onFormEvent( target: HTMLElement, committed: boolean ): void {
	const path: Undefinedable<string> = target.dataset.path;
	if( 'text-service' === target.getAttribute( 'name' ) ) {
		const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
		const key: string = ( target as HTMLSelectElement ).value;
		const index: number = cfg.text.services.findIndex( ( service: PanelTextService ): boolean => service.key === key );
		if( index !== m.get( 'textService' ) ) {
			_useService( index );
		}
	} else if( path ) {
		const value: string | number | boolean = _inputValue( target );
		const changed: boolean = value !== ( m.get( path ) ?? '' );
		m.set( path, value, false );
		if( path.startsWith( 'config/text/' ) ) {
			if( changed && path.endsWith( '/model' ) ) {
				_chooseModel();
			} else {
				_renderText();
			}
		} else if( path.startsWith( 'config/audio/' ) ) {
			_editAudio( path, changed, committed );
		}
	} else {
		const field: Undefinedable<string> = target.dataset.field;
		const row: Nullable<HTMLElement> = target.closest( '[data-idx]' );
		const collection: Nullable<HTMLElement> = target.closest( '[data-collection]' );
		if( field && row && collection ) {
			const idx: number = Number( row.dataset.idx );
			const coll: string = collection.dataset.collection ?? '';
			if( 'bands' === coll ) {
				const value: string | number | boolean = _inputValue( target );
				m.set( 'config/bands/' + idx + '/' + field, value, false );
			} else if( 'services' === coll ) {
				const input: HTMLInputElement = target as HTMLInputElement;
				_editService( idx, field, 'checkbox' === input.type ? input.checked : input.value, committed );
			} else if( 'themes' === coll ) {
				const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
				( cfg.themes[ idx ] as unknown as Record<string, unknown> )[ field ] = ( target as HTMLInputElement ).value;
				m.set( 'config', cfg, false );
				if( committed && ( 'band' === field || 'prompt' === field ) ) {
					_decorate();
					m.render();
				}
			}
		}
	}
	_renderMarks();
}

m.handlersPermanentAdd( '#app', 'input', ( e: Event ): void => {
	_onFormEvent( e.target as HTMLElement, false );
} );

m.handlersPermanentAdd( '#app', 'change', ( e: Event ): void => {
	_onFormEvent( e.target as HTMLElement, true );
} );

// The function of every data-action; a button inside a row acts on its index.
const actions: Record<string, ( idx: number, button: HTMLElement ) => unknown> = {
	saveBands: (): Promise<void> => _save( 'Bands', '/api/bands' ),
	saveThemes: (): Promise<void> => _save( 'Themes', '/api/themes' ),
	saveEndpoints: (): Promise<void> => _save( 'Endpoints', '/api/settings' ),
	saveGeneration: (): Promise<void> => _save( 'Generation', '/api/settings' ),
	saveStream: (): Promise<void> => _save( 'Stream', '/api/settings' ),
	openThemes: (): void => _activateTab( 'themes', false ),
	openEndpoints: (): void => _activateTab( 'endpoints', false ),
	toggleListen: toggleListen,
	refreshModels: (): Promise<void> => _textDiscovery.run(),
	refreshAudioModels: (): Promise<void> => _audioDiscovery.run(),
	removeAudioKey: removeAudioKey,
	addService: addService,
	removeService: removeService,
	removeServiceKey: removeServiceKey,
	copyStream: copyStream,
	answerYes: answerYes,
	addBand: addBand,
	removeBand: removeBand,
	addTheme: addTheme,
	removeTheme: removeTheme,
	toggleTheme: toggleTheme,
	resetTheme: resetTheme,
	setNext: setNext,
	resetAll: resetAll,
	resetTotalPlays: resetTotalPlays,
	moveThemeUp: ( idx: number ): void => moveRow( idx, -1, 'themes' ),
	moveThemeDown: ( idx: number ): void => moveRow( idx, 1, 'themes' ),
	moveBandUp: ( idx: number ): void => moveRow( idx, -1, 'bands' ),
	moveBandDown: ( idx: number ): void => moveRow( idx, 1, 'bands' )
};

m.handlersPermanentAdd( '#app', 'click', ( e: Event ): void => {
	const target: HTMLElement = e.target as HTMLElement;
	const tab: Nullable<HTMLElement> = target.closest( '[data-tab]' );
	if( tab ) {
		// DOM data-tab strings are untrusted: only a canonical tab id may
		// reach activation.
		const requested: string = tab.dataset.tab ?? '';
		const tabId: Undefinedable<PanelTabId> = panelTabIds.find( ( candidate: PanelTabId ): boolean => candidate === requested );
		if( tabId ) {
			_activateTab( tabId, false );
		}
	} else {
		const btn: Nullable<HTMLElement> = target.closest( '[data-action]' );
		if( btn ) {
			const row: Nullable<HTMLElement> = btn.closest( '[data-idx]' );
			void actions[ btn.dataset.action as string ]( Number( row?.dataset.idx ), btn );
			_renderMarks();
		}
	}
} );

// ────── Tab Keyboard Navigation ──────

const appEl: HTMLElement = document.getElementById( 'app' ) as HTMLElement;
appEl.addEventListener( 'keydown', ( e: KeyboardEvent ): void => {
	if( ( e.target as HTMLElement ).closest( '[data-tab]' ) ) {
		const next: Undefinedable<number> = nextPanelTabIndex( e.key, panelTabIds.indexOf( activePanelTabId( m ) ) );
		if( undefined !== next ) {
			e.preventDefault();
			_activateTab( panelTabIds[ next ], true );
		}
	}
} );

// ────── Drag Event Handlers ──────

appEl.addEventListener( 'dragstart', _onDragStart );
appEl.addEventListener( 'dragover', _onDragOver );
appEl.addEventListener( 'drop', _onDrop );
appEl.addEventListener( 'dragend', _onDragEnd );

// ────── Listening ──────

// The player of the stream, undefined while the panel is silent.
let _player: Undefinedable<HTMLAudioElement>;

function _setListenText( text: string ): void {
	m.set( 'listenText', text, false );
	m.render();
}

// Dropping the source closes the connection.
function _stopListening(): void {
	const player: HTMLAudioElement = _player as HTMLAudioElement;
	_player = undefined;
	player.pause();
	player.removeAttribute( 'src' );
	player.load();
	_setListenText( 'Listen' );
}

// A new player at every start: a new connection, so the sound is the live one.
// The events of a player that was stopped are ignored.
function toggleListen(): void {
	if( _player ) {
		_stopListening();
	} else {
		const player: HTMLAudioElement = new Audio( m.get( 'streamUrl' ) as string );
		const stop: ( failure?: string ) => void = ( failure?: string ): void => {
			if( player === _player ) {
				_stopListening();
				if( failure ) {
					_showFeedback( failure );
				}
			}
		};
		const fail: () => void = (): void => stop( 'Cannot play the stream' );
		_player = player;
		player.addEventListener( 'error', fail );
		player.addEventListener( 'ended', (): void => stop() );
		player.play().catch( fail );
		_setListenText( 'Stop' );
	}
}

// ────── Other Actions ──────

let _copyFeedbackTimer: Undefinedable<ReturnType<typeof setTimeout>>;

async function copyStream(): Promise<void> {
	const url: string = m.get( 'streamUrl' ) as string;
	let copied: boolean = false;
	try {
		if( navigator.clipboard && navigator.clipboard.writeText ) {
			await navigator.clipboard.writeText( url );
			copied = true;
		}
	} catch( error: unknown ) {
		copied = false;
	}
	if( !copied ) {
		copied = _fallbackCopy( url );
	}
	if( copied ) {
		_showFeedback( 'Stream URL copied' );
	} else {
		_showFeedback( 'Copy failed — select the URL manually' );
	}
}

// Pages served over plain HTTP copy through this path: a temporary off-screen
// textarea plus execCommand. It also serves a rejected Clipboard API. Fixed
// texts only, never the exception; the textarea is always removed from the DOM.
function _fallbackCopy( text: string ): boolean {
	let returnValue: boolean = false;
	const textarea: HTMLTextAreaElement = document.createElement( 'textarea' );
	textarea.value = text;
	textarea.setAttribute( 'readonly', '' );
	textarea.style.position = 'fixed';
	textarea.style.opacity = '0';
	try {
		document.body.appendChild( textarea );
		textarea.select();
		textarea.setSelectionRange( 0, text.length );
		if( document.execCommand( 'copy' ) ) {
			returnValue = true;
		}
	} catch( error: unknown ) {
		returnValue = false;
	} finally {
		if( textarea.parentNode ) {
			textarea.parentNode.removeChild( textarea );
		}
	}
	return returnValue;
}

function _showFeedback( message: string ): void {
	clearTimeout( _copyFeedbackTimer );
	m.set( 'copyFeedback', message, false );
	m.render();
	_copyFeedbackTimer = setTimeout( (): void => {
		m.set( 'copyFeedback', '', false );
		m.render();
	}, 2500 );
}

// ────── Hooks ──────

m.hooksInitAddPre( (): void => {
	void load();
} );

m.hooksRenderAddPost( (): void => {
	// Keep select values in sync with the model

	if( m.get( 'config' ) ) {
		_syncControls();
	}
} );

// Control values follow the model and the view: Myopie leaves the value of a
// rendered field and the choice of a select to the browser.
function _syncControls(): void {
	const cfg: PanelConfig = m.get( 'config' ) as PanelConfig;
	const view: TextView = m.get( 'textView' ) as TextView;
	const sync: ( selector: string, value: string, parent?: ParentNode ) => void = ( selector: string, value: string, parent: ParentNode = document ): void => {
		const control: Nullable<HTMLInputElement | HTMLSelectElement> = parent.querySelector( selector );
		if( control && control.value !== value ) {
			control.value = value;
		}
	};
	const chosen: ( options: LevelOption[] ) => string = ( options: LevelOption[] ): string => options.find( ( option: LevelOption ): boolean => option.selected )?.value ?? '';
	sync( '[data-path="config/audio/api"]', cfg.audio.api );
	sync( 'select[name="audio-model"]', cfg.audio.model );
	sync( '[data-path="config/generation/inferenceSteps"]', String( cfg.generation.inferenceSteps ?? '' ) );
	sync( '[data-path="config/generation/quality"]', String( cfg.generation.quality ?? '' ) );
	const rejected: Nullable<HTMLInputElement> = document.querySelector( 'input[name="gen-disable-rejected"]' );
	if( rejected ) {
		rejected.checked = true === cfg.generation.disableRejectedThemes;
	}
	sync( 'select[name="text-service"]', chosen( view.serviceOptions ) );
	sync( 'select[name="text-model"]', chosen( view.modelOptions ) );
	sync( 'select[name="text-level"]', chosen( view.levelOptions ) );

	// A row that moved keeps the values typed in its controls.
	for( const row of document.querySelectorAll<HTMLElement>( '[data-collection="themes"] [data-idx]' ) ) {
		const theme: PanelTheme = cfg.themes[ Number( row.dataset.idx ) ];
		sync( '[data-field="band"]', theme.band, row );
		sync( '[data-field="audioDuration"]', String( theme.audioDuration ?? '' ), row );
		sync( '[data-field="prompt"]', theme.prompt ?? '', row );
	}
	for( const row of document.querySelectorAll<HTMLElement>( '[data-collection="bands"] [data-idx]' ) ) {
		const band: PanelBand = cfg.bands[ Number( row.dataset.idx ) ];
		sync( '[data-field="name"]', band.name, row );
		sync( '[data-field="language"]', band.language ?? '', row );
		sync( '[data-field="style"]', band.style, row );
		sync( '[data-field="description"]', band.description, row );
	}

	const rows: NodeListOf<HTMLElement> = document.querySelectorAll( '[data-collection="services"] [data-idx]' );
	for( const row of rows ) {
		const service: PanelTextService = cfg.text.services[ Number( row.dataset.idx ) ];
		sync( '[data-field="name"]', service.name, row );
		sync( '[data-field="type"]', service.type, row );
		sync( '[data-field="url"]', service.url, row );
		sync( '[data-field="apiKey"]', service.apiKey ?? '', row );
		( row.querySelector( '[data-field="enabled"]' ) as HTMLInputElement ).checked = service.enabled;
		( row.querySelector( '[data-field="sessionHeader"]' ) as HTMLInputElement ).checked = true === service.sessionHeader;
	}
}

// ────── Startup ──────

setInterval( (): void => {
	void poll();
}, 5000 );
void poll();