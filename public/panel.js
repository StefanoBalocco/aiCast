import Myopie from 'https://cdn.jsdelivr.net/gh/StefanoBalocco/myopie.js/myopie.min.js';
import jTDAL from 'https://cdn.jsdelivr.net/npm/jtdal/jTDAL.min.js';

const tpl = document.getElementById( 'tpl' ).innerHTML;
const render = ( new jTDAL() ).CompileToFunction( tpl );

const initialData = {
	config: null,
	status: null,
	errors: [],
	streamUrl: location.origin + '/stream',
	streamOpen: false,
	streamHost: '',
	streamPort: '',
	bandsOpen: true,
	themesOpen: false,
	endpointsOpen: false,
	generationOpen: false,
	savingBands: false,
	savingThemes: false,
	savingSettings: false
};

const m = new Myopie( '#app', render, initialData );

// ────── Load & Poll ──────

async function load() {
	try {
		const resp = await fetch( '/api/config' );
		const cfg = await resp.json();
		m.set( 'config', cfg );
		_rebuild();
	} catch( e ) {
		console.error( 'Failed to load config', e );
	}
}

async function poll() {
	try {
		const resp = await fetch( '/api/status' );
		const data = await resp.json();
		m.set( 'status', data );
		_refreshPlays();
		m.render();
	} catch( e ) {
		console.error( 'Failed to poll status', e );
	}
}

// ────── Decorate ──────

function _decorate() {
	const cfg = m.get( 'config' );
	if( !cfg || !Array.isArray( cfg.bands ) || !Array.isArray( cfg.themes ) ) return;

	const status = m.get( 'status' );

	// Filter to saved bands only (those with bandKey from server)
	const savedBands = cfg.bands.filter( ( b ) => b.bandKey );

	const cL1 = cfg.themes.length;
	for( let iL1 = 0; iL1 < cL1; iL1++ ) {
		const theme = cfg.themes[ iL1 ];
		theme.options = savedBands.map( ( b ) => ( {
			value: b.bandKey,
			label: b.bandName || b.prompt || ( 'Band ' + b.bandKey.substring( 0, 8 ) ),
			selected: b.bandKey === theme.band
		} ) );
		const slot = _lookupSlot( theme, cfg, status );
		theme.plays = slot.plays;
		theme.ribbonLive = slot.live;
		theme.ribbonNext = slot.next;
		theme.audioDurationPlaceholder = cfg.generation.audioDuration;
	}

	// Mark bands without bandKey as new
	const cL2 = cfg.bands.length;
	for( let iL2 = 0; iL2 < cL2; iL2++ ) {
		cfg.bands[ iL2 ].isNew = !cfg.bands[ iL2 ].bandKey;
	}
}

// ────── Rebuild & Sync ──────

function _rebuild() {
	const cfg = m.get( 'config' );
	if( !cfg || !Array.isArray( cfg.bands ) || !Array.isArray( cfg.themes ) ) return;

	_initializeCollapseState( cfg );
	_decorate();

	const sl = cfg.streamListen;
	m.set( 'streamHost', sl ? sl.host : '', false );
	m.set( 'streamPort', sl ? sl.port : '', false );
	let streamUrl;
	if( sl && sl.port ) {
		streamUrl = location.protocol + '//' + location.hostname + ':' + sl.port + '/stream';
	} else {
		streamUrl = location.origin + '/stream';
	}
	m.set( 'streamUrl', streamUrl, false );

	_refreshPlays();
	m.render();
}

function _refreshPlays() {
	const cfg = m.get( 'config' );
	const status = m.get( 'status' );

	if( !cfg || !Array.isArray( cfg.themes ) || !status ) return;

	const cL1 = cfg.themes.length;
	for( let iL1 = 0; iL1 < cL1; iL1++ ) {
		const theme = cfg.themes[ iL1 ];
		const slot = _lookupSlot( theme, cfg, status );
		theme.plays = slot.plays;
		theme.ribbonLive = slot.live;
		theme.ribbonNext = slot.next;
	}

	m.set( 'config', cfg, false );
}

function _lookupSlot( theme, cfg, status ) {
	let returnValue = { plays: 0, live: false, next: false };
	if( status ) {
		const band = cfg.bands.find( ( b ) => b.bandKey === theme.band );
		if( band ) {
			const match = status.counts.find( ( c ) => c.prompt === band.prompt && c.language === band.language );
			if( match ) {
				const slotName = !theme.prompt || '' === theme.prompt.trim() ? '[instrumental]' : theme.prompt;
				const slot = match.slots.find( ( s ) => s.name === slotName );
				if( slot ) {
					returnValue = slot;
				}
			}
		}
	}
	return returnValue;
}

// ────── Save ──────

async function saveBands() {
	m.set( 'errors', [] );
	m.set( 'savingBands', true );
	m.render();

	try {
		const cfg = m.get( 'config' );
		const payload = {
			bands: cfg.bands.map( ( b ) => ( {
				bandKey: b.bandKey,
				prompt: b.prompt,
				language: b.language,
				comment: b.comment
			} ) )
		};
		const resp = await fetch( '/api/bands', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( payload )
		} );
		if( resp.ok ) {
			// Reload config to pick up remapped themes and generated keys
			await load();
		} else {
			const data = await resp.json();
			m.set( 'errors', data.errors || ( data.error ? [ data.error ] : [ 'Save failed' ] ) );
		}
	} catch( e ) {
		m.set( 'errors', [ String( e ) ] );
	} finally {
		m.set( 'savingBands', false );
		m.render();
	}
}

async function saveThemes() {
	m.set( 'errors', [] );
	m.set( 'savingThemes', true );
	m.render();

	try {
		const cfg = m.get( 'config' );
		const payload = {
			themes: cfg.themes.map( ( t ) => {
				const entry = { band: t.band, prompt: t.prompt, enabled: t.enabled };
				if( '' !== t.audioDuration && null != t.audioDuration ) {
					entry.audioDuration = Number( t.audioDuration );
				}
				return entry;
			} )
		};
		const resp = await fetch( '/api/themes', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( payload )
		} );
		if( resp.ok ) {
			await load();
		} else {
			const data = await resp.json();
			m.set( 'errors', data.errors || ( data.error ? [ data.error ] : [ 'Save failed' ] ) );
		}
	} catch( e ) {
		m.set( 'errors', [ String( e ) ] );
	} finally {
		m.set( 'savingThemes', false );
		m.render();
	}
}

async function saveSettings() {
	m.set( 'errors', [] );
	m.set( 'savingSettings', true );
	m.render();

	try {
		const cfg = m.get( 'config' );
		let quality = cfg.generation.quality;
		if( '' === quality || null === quality || undefined === quality ) {
			quality = null;
		} else {
			quality = Number( quality );
		}
		const streamHost = m.get( 'streamHost' );
		const streamPort = m.get( 'streamPort' );
		let streamListen = null;
		if( '' !== streamHost && null != streamHost && '' !== streamPort && null != streamPort ) {
			streamListen = { host: streamHost, port: Number( streamPort ) };
		}
		const payload = {
			stationName: cfg.stationName,
			listen: cfg.listen,
			streamListen: streamListen,
			audio: cfg.audio,
			text: cfg.text,
			generation: {
				audioDuration: cfg.generation.audioDuration,
				inferenceSteps: cfg.generation.inferenceSteps,
				quality: quality,
				lookahead: cfg.generation.lookahead
			}
		};
		const resp = await fetch( '/api/settings', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( payload )
		} );
		if( resp.ok ) {
			await load();
		} else {
			const data = await resp.json();
			m.set( 'errors', data.errors || ( data.error ? [ data.error ] : [ 'Save failed' ] ) );
		}
	} catch( e ) {
		m.set( 'errors', [ String( e ) ] );
	} finally {
		m.set( 'savingSettings', false );
		m.render();
	}
}

// ────── Band Management ──────

function addBand() {
	const cfg = m.get( 'config' );
	if( !cfg || !Array.isArray( cfg.bands ) ) return;

	const newEntry = {
		prompt: '',
		language: 'en',
		bandName: '',
		comment: ''
	};
	cfg.bands = [ ...cfg.bands, newEntry ];
	m.set( 'config', cfg );
	if( 1 === cfg.bands.length ) {
		m.set( 'themesOpen', true, false );
	}
	_rebuild();
}

function removeBand( idx ) {
	if( !confirm( 'Remove this band and all its themes?' ) ) return;

	const cfg = m.get( 'config' );
	if( !cfg || !Array.isArray( cfg.bands ) || !Array.isArray( cfg.themes ) ) return;

	const removedBandKey = cfg.bands[ idx ] ? cfg.bands[ idx ].bandKey : null;
	cfg.bands = cfg.bands.filter( ( _, iL1 ) => iL1 !== idx );

	// Remove themes for this band
	if( removedBandKey ) {
		cfg.themes = cfg.themes.filter( ( t ) => t.band !== removedBandKey );
	}

	m.set( 'config', cfg );
	if( 0 === cfg.bands.length ) {
		m.set( 'themesOpen', false, false );
	}
	_rebuild();
}

// ────── Theme Management ──────

function addTheme() {
	const cfg = m.get( 'config' );

	if( !cfg || !Array.isArray( cfg.bands ) || !Array.isArray( cfg.themes ) ) return;

	const savedBands = cfg.bands.filter( ( b ) => b.bandKey );
	if( 0 === savedBands.length ) {
		alert( 'Add and save a band first.' );
		return;
	}

	const newTheme = {
		band: savedBands[ 0 ].bandKey,
		prompt: '',
		enabled: true
	};
	cfg.themes = [ ...cfg.themes, newTheme ];

	m.set( 'config', cfg );
	_rebuild();
}

function removeTheme( idx ) {
	const cfg = m.get( 'config' );
	if( !cfg || !Array.isArray( cfg.themes ) ) return;

	cfg.themes = cfg.themes.filter( ( _, iL1 ) => iL1 !== idx );
	m.set( 'config', cfg );
	_rebuild();
}

function toggleTheme( idx ) {
	const cfg = m.get( 'config' );
	if( !cfg || !Array.isArray( cfg.themes ) || !cfg.themes[ idx ] ) return;

	cfg.themes[ idx ].enabled = !cfg.themes[ idx ].enabled;
	m.set( 'config', cfg );
	_decorate();
	m.render();
}

// ────── Reset Play Counters ──────

async function resetTheme( idx ) {
	const cfg = m.get( 'config' );
	if( !cfg || !Array.isArray( cfg.themes ) || !cfg.themes[ idx ] ) return;
	const theme = cfg.themes[ idx ];
	if( !theme.band ) return;
	const label = !theme.prompt || '' === theme.prompt.trim() ? '[instrumental]' : theme.prompt;
	if( !confirm( `Reset play counter for "${ label }"?` ) ) return;
	try {
		const resp = await fetch( '/api/reset', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( { band: theme.band, theme: theme.prompt || '' } )
		} );
		if( resp.ok ) {
			await poll();
		} else {
			console.error( 'Reset failed' );
		}
	} catch( e ) {
		console.error( 'Reset failed', e );
	}
}

async function resetAll() {
	if( !confirm( 'Reset all play counters?' ) ) return;
	try {
		const resp = await fetch( '/api/reset', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( {} )
		} );
		if( resp.ok ) {
			await poll();
		} else {
			console.error( 'Reset failed' );
		}
	} catch( e ) {
		console.error( 'Reset failed', e );
	}
}

async function resetTotalPlays() {
	if( !confirm( 'Reset songs played counter?' ) ) return;
	try {
		const resp = await fetch( '/api/totalplays/reset', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify( {} )
		} );
		if( resp.ok ) {
			await poll();
		} else {
			console.error( 'Reset failed' );
		}
	} catch( e ) {
		console.error( 'Reset failed', e );
	}
}

// ────── Drag to Reorder ──────

let _dragSourceIdx = null;

function _onDragStart( e ) {
	const target = e.target;
	const handle = target.closest( '[data-drag-handle]' );
	if( !handle ) return;

	const row = handle.closest( '[data-idx]' );
	if( !row ) return;

	_dragSourceIdx = Number( row.dataset.idx );
	e.dataTransfer.effectAllowed = 'move';
	e.dataTransfer.setData( 'text/plain', String( _dragSourceIdx ) );
}

function _onDragOver( e ) {
	const row = e.target.closest( '[data-idx]' );
	if( !row ) return;
	e.preventDefault();
}

function _onDrop( e ) {
	const row = e.target.closest( '[data-idx]' );
	if( !row ) return;

	const targetIdx = Number( row.dataset.idx );
	if( null === _dragSourceIdx || _dragSourceIdx === targetIdx ) return;

	const cfg = m.get( 'config' );
	if( !cfg || !Array.isArray( cfg.themes ) ) return;

	const theme = cfg.themes[ _dragSourceIdx ];
	cfg.themes.splice( _dragSourceIdx, 1 );
	cfg.themes.splice( targetIdx, 0, theme );

	m.set( 'config', cfg );
	_decorate();
	m.render();

	_dragSourceIdx = null;
}

function _onDragEnd() {
	_dragSourceIdx = null;
}

// ────── Event Binding ──────

m.handlersPermanentAdd( '#app', 'input', ( e ) => {
	const target = e.target;

	if( target.dataset.path ) {
		const path = target.dataset.path;
		const value = 'number' === target.type ? Number( target.value ) : target.value;
		m.set( path, value, false );
		return;
	}

	const field = target.dataset.field;
	const row = target.closest( '[data-idx]' );
	const collection = target.closest( '[data-collection]' );

	if( !field || !row || !collection ) return;

	const idx = Number( row.dataset.idx );
	const coll = collection.dataset.collection;

	if( 'bands' === coll ) {
		const value = 'number' === target.type ? Number( target.value ) : target.value;
		m.set( 'config/bands/' + idx + '/' + field, value, false );
	} else if( 'themes' === coll ) {
		const cfg = m.get( 'config' );
		if( cfg && cfg.themes && cfg.themes[ idx ] ) {
			const value = target.value;
			cfg.themes[ idx ][ field ] = value;
			m.set( 'config', cfg, false );
		}
	}
} );

m.handlersPermanentAdd( '#app', 'change', ( e ) => {
	const target = e.target;

	if( target.dataset.path ) {
		const path = target.dataset.path;
		const value = 'number' === target.type ? Number( target.value ) : target.value;
		m.set( path, value, false );
		return;
	}

	const field = target.dataset.field;
	const row = target.closest( '[data-idx]' );
	const collection = target.closest( '[data-collection]' );

	if( !field || !row || !collection ) return;

	const idx = Number( row.dataset.idx );
	const coll = collection.dataset.collection;

	if( 'bands' === coll ) {
		const value = 'number' === target.type ? Number( target.value ) : target.value;
		m.set( 'config/bands/' + idx + '/' + field, value, false );
	} else if( 'themes' === coll ) {
		const cfg = m.get( 'config' );
		if( cfg && cfg.themes && cfg.themes[ idx ] ) {
			const value = target.value;
			cfg.themes[ idx ][ field ] = value;
			m.set( 'config', cfg, false );
			if( 'band' === field || 'prompt' === field ) {
				_decorate();
				m.render();
			}
		}
	}
} );

m.handlersPermanentAdd( '#app', 'click', ( e ) => {
	const btn = e.target.closest( '[data-action]' );
	if( !btn ) return;

	const action = btn.dataset.action;

	if( 'saveBands' === action ) {
		saveBands();
	} else if( 'saveThemes' === action ) {
		saveThemes();
	} else if( 'saveSettings' === action ) {
		saveSettings();
	} else if( 'copyStream' === action ) {
		copyStream();
	} else if( 'addBand' === action ) {
		addBand();
	} else if( 'removeBand' === action ) {
		const row = btn.closest( '[data-idx]' );
		if( row ) {
			const idx = Number( row.dataset.idx );
			removeBand( idx );
		}
	} else if( 'addTheme' === action ) {
		addTheme();
	} else if( 'removeTheme' === action ) {
		const row = btn.closest( '[data-idx]' );
		if( row ) {
			const idx = Number( row.dataset.idx );
			removeTheme( idx );
		}
	} else if( 'toggleTheme' === action ) {
		const row = btn.closest( '[data-idx]' );
		if( row ) {
			const idx = Number( row.dataset.idx );
			toggleTheme( idx );
		}
	} else if( 'resetTheme' === action ) {
		const row = btn.closest( '[data-idx]' );
		if( row ) {
			const idx = Number( row.dataset.idx );
			resetTheme( idx );
		}
	} else if( 'resetAll' === action ) {
		resetAll();
	} else if( 'resetTotalPlays' === action ) {
		resetTotalPlays();
	}
} );

// ────── Drag Event Handlers ──────

let _collapseInitDone = false;

function _initializeCollapseState( cfg ) {
	if( !_collapseInitDone ) {
		m.set( 'bandsOpen', 0 === cfg.bands.length, false );
		m.set( 'themesOpen', 0 < cfg.bands.length, false );
		m.set( 'endpointsOpen', false, false );
		m.set( 'generationOpen', false, false );
		m.set( 'streamOpen', !!cfg.streamListen, false );
		_collapseInitDone = true;
	}
}

// ────── Collapse State ──────

const appEl = document.getElementById( 'app' );
appEl.addEventListener( 'dragstart', _onDragStart );
appEl.addEventListener( 'dragover', _onDragOver );
appEl.addEventListener( 'drop', _onDrop );
appEl.addEventListener( 'dragend', _onDragEnd );

// Sync toggle events back to model (capture phase)
appEl.addEventListener( 'toggle', ( e ) => {
	const d = e.target;
	if( 'DETAILS' !== d.tagName ) { return; }
	const section = d.dataset.section;
	if( 'bands' === section ) { m.set( 'bandsOpen', d.open, false ); }
	else if( 'themes' === section ) { m.set( 'themesOpen', d.open, false ); }
	else if( 'endpoints' === section ) { m.set( 'endpointsOpen', d.open, false ); }
	else if( 'generation' === section ) { m.set( 'generationOpen', d.open, false ); }
	else if( 'stream' === section ) { m.set( 'streamOpen', d.open, false ); }
}, true );

// ────── Other Actions ──────

function copyStream() {
	const url = m.get( 'streamUrl' );
	navigator.clipboard.writeText( url );
}

// ────── Hooks ──────

m.hooksInitAddPre( () => {
	load();
} );

m.hooksRenderAddPost( () => {
	// Keep select values in sync with config
	const cfg = m.get( 'config' );
	if( !cfg ) return;

	const apiSelect = document.querySelector( '[data-path="config/audio/api"]' );
	if( apiSelect ) {
		apiSelect.value = cfg.audio.api;
	}

	const qualitySelect = document.querySelector( '[data-path="config/generation/quality"]' );
	if( qualitySelect ) {
		const q = cfg.generation.quality;
		qualitySelect.value = ( null === q || undefined === q ) ? '' : String( q );
	}
} );

// ────── Startup ──────

setInterval( () => poll(), 5000 );
poll();
