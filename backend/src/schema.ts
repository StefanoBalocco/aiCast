import { z } from 'zod';
import { Keys } from './keys.js';
import type { AudioApi, Band, Config, TextService, TextServiceType, Theme } from './keys.js';
import { TextServices } from './services.js';

export type ConfigPatchResult = { config: Config } | { errors: string[] };

export class Settings {
	private static _audioApis: AudioApi[] = [ 'acestep', 'acestep.cpp', 'audio.cpp' ];

	// Every check carries the end of its message: check() puts the field path in front.
	// Fields fail without aborting, so the rules across members and entries report too.
	private static _text: z.ZodType<string> = Settings._field<string>( Settings._isText, 'must be a non-empty string' );

	private static _string: z.ZodType<string> = Settings._field<string>( ( value: unknown ): boolean => 'string' === typeof value, 'must be a string' );

	private static _boolean: z.ZodType<boolean> = Settings._field<boolean>( ( value: unknown ): boolean => 'boolean' === typeof value, 'must be a boolean' );

	private static _id: z.ZodType<string> = Settings._field<string>( ( value: unknown ): boolean => 'string' === typeof value && /^[0-9a-f]{32}$/.test( value ), 'must be 32 lowercase hex characters' );

	private static _listen = z.object( {
		host: Settings._text,
		port: Settings._integer( 1, 65535, 'must be an integer between 1 and 65535' )
	}, { error: 'must be an object' } );

	private static _bands = z.array( z.object( {
		id: Settings._id,
		name: Settings._string,
		style: Settings._text,
		description: Settings._string,
		language: Settings._field<string>( ( value: unknown ): boolean => 'string' === typeof value && /^[a-z]{2}$/i.test( value ), 'must be exactly 2 ISO 639-1 letters' ).optional()
	}, { error: 'must be an object' } ), { error: 'must be an array' } ).superRefine( ( bands, context ) => {
		Settings._duplicates( context, bands.map( ( band: Band ): unknown => band.id ), [], 'bands', 'band id' );
	} );

	private static _themes = z.array( z.object( {
		// A string is judged by the rule across bands and themes
		band: Settings._field<string>( ( value: unknown ): boolean => 'string' === typeof value, 'references an unknown bandKey' ),
		prompt: Settings._field<string>( ( value: unknown ): boolean => 'string' === typeof value, 'must be a string or omitted' ).optional(),
		enabled: Settings._boolean,
		audioDuration: Settings._integer( 10, 600, 'must be an integer between 10 and 600' ).optional()
	}, { error: 'must be an object' } ), { error: 'must be an array' } ).superRefine( ( themes, context ) => {
		const identities: unknown[] = themes.map( ( theme: Theme ): unknown => 'string' === typeof theme.band && ( undefined === theme.prompt || 'string' === typeof theme.prompt ) ? JSON.stringify( [ theme.band, Keys.themeKey( theme.prompt ) ] ) : undefined );
		Settings._duplicates( context, identities, [], 'themes', 'band and themeKey' );
	} );

	private static _service = z.object( {
		id: Settings._id,
		enabled: Settings._boolean,
		name: Settings._string,
		type: Settings._field<TextServiceType>( ( value: unknown ): boolean => TextServices.types.includes( value as TextServiceType ), `must be one of: ${ TextServices.types.join( ', ' ) }` ),
		url: Settings._text,
		apiKey: Settings._string,
		model: Settings._string,
		reasoningEffort: Settings._field<string>( ( value: unknown ): boolean => 'string' === typeof value && TextServices.levelPattern.test( value ), 'must be 1 to 32 letters, digits, hyphens or underscores' ).optional(),
		temperature: Settings._field<number>( ( value: unknown ): boolean => 'number' === typeof value && 0.75 <= value && 2 >= value, 'must be a number between 0.75 and 2' ).optional(),
		sessionHeader: Settings._boolean.optional()
	}, { error: 'must be an object' } ).superRefine( ( service, context ) => {
		// A level of the wrong shape is already reported by its field
		const level: unknown = service.reasoningEffort;
		if( 'anthropic' === service.type && 'string' === typeof level && TextServices.levelPattern.test( level ) && !TextServices.standardLevels.includes( level ) ) {
			context.addIssue( { code: 'custom', path: [ 'reasoningEffort' ], message: `must be one of: ${ TextServices.standardLevels.join( ', ' ) }` } );
		}
	} );

	private static _textSection = z.object( {
		// A string is judged by the rule across members
		active: Settings._field<string>( ( value: unknown ): boolean => 'string' === typeof value, 'must be the id of a service' ),
		services: z.array( Settings._service, { error: 'must be an array' } )
	}, { error: 'must be an object' } ).superRefine( ( text, context ) => {
		const ids: unknown[] = text.services.map( ( service ): unknown => service.id );
		const addresses: unknown[] = text.services.map( ( service: TextService ): unknown => {
			const base: string = 'string' === typeof service.url ? TextServices.baseUrl( service ) : '';
			return '' === base ? undefined : JSON.stringify( [ service.type, URL.canParse( base ) ? new URL( base ).href : base ] );
		} );
		Settings._duplicates( context, ids, [ 'services' ], 'text.services', 'id' );
		Settings._duplicates( context, addresses, [ 'services' ], 'text.services', 'type and address' );
		if( 'string' === typeof text.active && ( 0 === ids.length ? '' !== text.active : !ids.includes( text.active ) ) ) {
			context.addIssue( { code: 'custom', path: [ 'active' ], message: 'must be the id of a service' } );
		}
	} );

	private static _schema = z.object( {
		stationName: Settings._text,
		listen: Settings._listen,
		streamListen: Settings._listen.optional(),
		dataDir: Settings._text,
		bands: Settings._bands,
		themes: Settings._themes,
		audio: z.object( {
			url: Settings._text,
			apiKey: Settings._string,
			api: Settings._field<AudioApi>( ( value: unknown ): boolean => Settings._audioApis.includes( value as AudioApi ), `must be one of: ${ Settings._audioApis.join( ', ' ) }` ),
			model: Settings._field<string>( ( value: unknown ): boolean => 'string' === typeof value, 'must be a non-empty string' )
		}, { error: 'must be an object' } ).superRefine( ( audio, context ) => {
			if( 'audio.cpp' === audio.api && 'string' === typeof audio.model && '' === audio.model.trim() ) {
				context.addIssue( { code: 'custom', path: [ 'model' ], message: 'must be a non-empty string' } );
			}
		} ),
		text: Settings._textSection,
		generation: z.object( {
			audioDuration: Settings._integer( 10, 600, 'must be an integer between 10 and 600' ),
			inferenceSteps: Settings._integer( 1, 200, 'must be an integer between 1 and 200' ).optional(),
			quality: Settings._integer( 0, 8, 'must be an integer between 0 and 8' ).optional(),
			lookahead: Settings._integer( 1, Infinity, 'must be an integer >= 1' ),
			disableRejectedThemes: Settings._boolean.optional()
		}, { error: 'must be an object' } )
	}, { error: 'Config must be an object' } ).superRefine( ( settings, context ) => {
		const stream: typeof settings.streamListen = settings.streamListen;
		if( stream && stream.host === settings.listen.host && stream.port === settings.listen.port ) {
			context.addIssue( { code: 'custom', path: [ 'streamListen' ], message: 'must differ from listen (same host and port)' } );
		}
		const ids: Set<string> = new Set( settings.bands.map( ( band: Band ): string => band.id ) );
		settings.themes.forEach( ( theme: Theme, index: number ): void => {
			if( 'string' === typeof theme.band && !ids.has( theme.band ) ) {
				context.addIssue( { code: 'custom', path: [ 'themes', index, 'band' ], message: 'references an unknown bandKey' } );
			}
		} );
	} );

	/** The configuration as read by the schema, or one message, led by the full field path, for every problem. */
	public static check( raw: unknown ): ConfigPatchResult {
		const result = Settings._schema.safeParse( raw );
		return result.success ? { config: result.data } : { errors: result.error.issues.map( ( issue: z.core.$ZodIssue ): string => 0 === issue.path.length ? issue.message : `${ Settings._path( issue.path ) } ${ issue.message }` ) };
	}

	/** Reports every entry whose identity an earlier entry has; an entry without identity stands alone. */
	private static _duplicates( context: z.RefinementCtx, identities: unknown[], path: PropertyKey[], name: string, what: string ): void {
		identities.forEach( ( identity: unknown, index: number ): void => {
			const first: number = identities.indexOf( identity );
			if( undefined !== identity && first < index ) {
				context.addIssue( { code: 'custom', path: [ ...path, index ], message: `duplicates ${ name }[${ first }]: same ${ what }` } );
			}
		} );
	}

	private static _isText( value: unknown ): boolean {
		return 'string' === typeof value && 0 !== value.trim().length;
	}

	private static _field<T>( check: ( value: unknown ) => boolean, message: string ): z.ZodType<T> {
		return z.custom<T>( check, { error: message, abort: false } );
	}

	private static _integer( min: number, max: number, message: string ): z.ZodType<number> {
		return Settings._field<number>( ( value: unknown ): boolean => Number.isInteger( value ) && min <= ( value as number ) && max >= ( value as number ), message );
	}

	private static _path( path: PropertyKey[] ): string {
		return path.reduce<string>( ( text: string, key: PropertyKey ): string => {
			let returnValue: string;
			if( 'number' === typeof key ) {
				returnValue = `${ text }[${ key }]`;
			} else {
				returnValue = '' === text ? String( key ) : `${ text }.${ String( key ) }`;
			}
			return returnValue;
		}, '' );
	}
}
