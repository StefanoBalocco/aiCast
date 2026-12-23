import type { TextConfig, TextService, TextServiceType } from './keys.js';
import type { Undefinedable } from './types.js';

export class TextServices {
	public static readonly types: readonly TextServiceType[] = [ 'openai', 'anthropic' ];
	/** Standard thinking level names, from least to most. */
	public static readonly standardLevels: readonly string[] = [ 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max' ];
	/** A thinking level: servers define their own names. */
	public static readonly levelPattern: RegExp = /^[A-Za-z0-9_-]{1,32}$/;

	/** The address a service is called at, without trailing slashes. */
	public static baseUrl( service: Pick<TextService, 'url'> ): string {
		return service.url.trim().replace( /\/+$/, '' );
	}

	/** The first enabled service with an address and a model, in list order from the chosen one, wrapping around. */
	public static usable( text: TextConfig ): Undefinedable<TextService> {
		const chosen: number = text.services.findIndex( ( service: TextService ): boolean => service.id === text.active );
		return [ ...text.services.slice( chosen ), ...text.services.slice( 0, chosen ) ].find( ( service: TextService ): boolean => service.enabled && '' !== TextServices.baseUrl( service ) && '' !== service.model.trim() );
	}
}
