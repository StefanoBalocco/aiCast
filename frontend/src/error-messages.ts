import type { Undefinedable } from './types.js';

// Strict literal allowlist of every non-value message the server API can emit.
// Index placeholders use [N]; numeric indexes are normalized before matching.
// Anything not in this list is replaced by the operation-specific fallback.
export const knownApiMessages: readonly string[] = [
	// Requests
	'Invalid request: expected a JSON object',
	// PUT /api/bands and /api/themes
	'bands must be an array',
	'bands[N] must be an object',
	'bands[N].id must be 32 lowercase hex characters',
	'bands[N] duplicates bands[N]: same band id',
	'bands[N].bandKey references an unknown band id',
	'bands[N].name must be a string',
	'bands[N].style must be a non-empty string',
	'bands[N].description must be a string',
	'bands[N].description must be a non-empty string',
	'bands[N].language must be exactly 2 ISO 639-1 letters',
	'An enabled text service with a model is required to create a band',
	'Band generation failed',
	'themes must be an array',
	'themes[N] must be an object',
	'themes[N].band references an unknown bandKey',
	'themes[N].prompt must be a string or omitted',
	'themes[N].enabled must be a boolean',
	'themes[N].audioDuration must be an integer between 10 and 600',
	'themes[N] duplicates themes[N]: same band and themeKey',
	// PUT /api/settings
	'Settings must not contain bands or themes',
	'stationName must be a non-empty string',
	'dataDir must be a non-empty string',
	'listen must be an object',
	'listen.host must be a non-empty string',
	'listen.port must be an integer between 1 and 65535',
	'streamListen must be an object',
	'streamListen.host must be a non-empty string',
	'streamListen.port must be an integer between 1 and 65535',
	'streamListen must differ from listen (same host and port)',
	'audio must be an object',
	'audio.url must be a non-empty string',
	'audio.apiKey must be a string',
	'audio.api must be one of: acestep, acestep.cpp, audio.cpp',
	'audio.model must be a non-empty string',
	'text must be an object',
	'text.services must be an array',
	'text.services[N] must be an object',
	'text.services[N].id must be 32 lowercase hex characters',
	'text.services[N].enabled must be a boolean',
	'text.services[N].name must be a string',
	'text.services[N].type must be one of: openai, anthropic',
	'text.services[N].url must be a non-empty string',
	'text.services[N].apiKey must be a string',
	'text.services[N].model must be a string',
	'text.services[N].reasoningEffort must be 1 to 32 letters, digits, hyphens or underscores',
	'text.services[N].reasoningEffort must be one of: none, minimal, low, medium, high, xhigh, max',
	'text.services[N].temperature must be a number between 0.75 and 2',
	'text.services[N].sessionHeader must be a boolean',
	'text.services[N] duplicates text.services[N]: same id',
	'text.services[N] duplicates text.services[N]: same type and address',
	'text.active must be the id of a service',
	'text.services[N].id references an unknown service',
	'The text service in use must have a model',
	'generation must be an object',
	'generation.audioDuration must be an integer between 10 and 600',
	'generation.inferenceSteps must be an integer between 1 and 200',
	'generation.quality must be an integer between 0 and 8',
	'generation.lookahead must be an integer >= 1',
	'generation.disableRejectedThemes must be a boolean',
	'Config must be an object',
	// POST /api/text/models and /api/text/levels
	'Invalid text service type',
	'Invalid text endpoint URL',
	'Invalid levels request',
	'Model discovery timed out',
	'Model discovery failed',
	// POST /api/audio/models
	'Invalid audio endpoint URL',
	// POST /api/reset and /api/next
	'Unknown bandKey',
	'Invalid reset request',
	'Invalid next request',
	'Unknown or disabled band/theme pair'
];

function _normalizeIndexes( message: string ): string {
	return message.replace( /\[\d+\]/g, '[N]' );
}

// Reduces an untrusted server error payload to model-safe error state:
// known non-value messages pass through, everything else collapses to the
// fixed per-operation fallback. Never reflects request or exception text.
export function apiErrorMessages( payload: unknown, fallback: string ): string[] {
	const raw: Undefinedable<{ errors?: unknown; error?: unknown }> = payload as Undefinedable<{ errors?: unknown; error?: unknown }>;
	const candidates: unknown[] = Array.isArray( raw?.errors ) ? raw.errors : [ raw?.error ];
	const known: Set<string> = new Set( knownApiMessages.map( _normalizeIndexes ) );
	const messages: string[] = candidates.filter( ( item: unknown ): item is string => 'string' === typeof item )
		.map( ( message: string ): string => known.has( _normalizeIndexes( message ) ) ? message : fallback );
	return 0 < messages.length ? messages : [ fallback ];
}
