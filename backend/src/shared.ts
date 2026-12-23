import type { ConfigStore } from './config.js';
import { Failure } from './failure.js';
import type { TextService } from './keys.js';
import { Llm } from './llm.js';
import { Log } from './log.js';
import { Reports } from './reports.js';
import { TextServices } from './services.js';
import type { Undefinedable } from './types.js';

/** A text service the daemon turned off, and why. */
export interface TextError { service: string; reason: string; }

export class Shared {
	private static _instance: Undefinedable<Shared>;
	private _llm: Undefinedable<Llm>;
	private _textService: Undefinedable<string>;
	private _textErrors: TextError[] = [];

	private constructor() {}

	public static get instance(): Shared {
		return ( Shared._instance ??= new Shared() );
	}

	/** Builds the client of the text service in use, when there is one. */
	public static applyConfig( store: ConfigStore ): void {
		const instance: Shared = Shared.instance;
		instance._textErrors = [];
		instance._use( store );
	}

	// Builds the client of the service in use, and returns that service
	private _use( store: ConfigStore ): Undefinedable<TextService> {
		const service: Undefinedable<TextService> = TextServices.usable( store.config.text );
		this._textService = service?.id;
		this._llm = undefined;
		if( service ) {
			const client: Llm = new Llm( service, undefined, ( reason: string ): void => this._disable( client, store, service, reason ) );
			this._llm = client;
		}
		return service;
	}

	// Turns the service of a failed client off and hands over to the next one, unless newer settings replaced the client
	private _disable( client: Llm, store: ConfigStore, service: TextService, reason: string ): void {
		if( client === this._llm ) {
			this._llm = undefined;
			this._textService = undefined;
			this._report( service.id, reason );
			Log.line( 'llm', `${ Log.clean( service.model ) } disabled: tick Enabled in the panel to use it again` );
			store.disableTextService( service ).then( ( disabled: boolean ): void => {
				if( disabled ) {
					// Settings applied while the disabling waited clear the report and may rebuild this client
					this._report( service.id, reason );
					if( !this._textService || service.id === this._textService ) {
						const next: Undefinedable<TextService> = this._use( store );
						if( next ) {
							Log.line( 'llm', `${ Log.clean( next.model ) } takes over` );
						}
					}
				}
			} ).catch( ( error: unknown ): void => {
				Log.line( 'llm', `saving the disabled service failed: ${ Failure.describe( error ) }` );
			} );
		}
	}

	private _report( service: string, reason: string ): void {
		this._textErrors = Reports.with( this._textErrors, { service, reason }, ( entry: TextError ): string => entry.service );
	}

	public get llm(): Undefinedable<Llm> {
		return this._llm;
	}

	/** Id of the text service of the client. */
	public get textService(): Undefinedable<string> {
		return this._textService;
	}

	/** The services turned off after a failure, until the settings change. */
	public get textErrors(): TextError[] {
		return this._textErrors;
	}
}
