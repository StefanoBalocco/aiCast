import { createHash } from 'node:crypto';
import { ConfigStore } from '#backend/config.js';
import type { TextConfig, TextService } from '#backend/keys.js';
import { Shared } from '#backend/shared.js';
import type { Nullable } from '#frontend/types.js';

export const textServiceId: string = '0123456789abcdef0123456789abcdef';

export function textConfig( overrides: Partial<TextService> = {} ): TextConfig {
	const service: TextService = { id: textServiceId, enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', apiKey: '', model: 'gpt-4', ...overrides };
	return { active: service.id, services: [ service ] };
}

/** A band id made from readable words, the same at every call. */
export function testBandId( ...words: Array<string | undefined> ): string {
	return createHash( 'md5' ).update( words.join( '/' ) ).digest( 'hex' );
}

/** A store that keeps its configuration in memory. */
export function memoryStore( text: TextConfig ): ConfigStore {
	const store: ConfigStore = new ConfigStore( '', async (): Promise<void> => {} );
	store.config.text = text;
	return store;
}

/** Leaves the shared text client without a service. */
export function clearShared(): void {
	Shared.applyConfig( memoryStore( { active: '', services: [] } ) );
}

/** The popover on screen and the button it was shown from. */
export interface PopoverStub {
	shown: Nullable<HTMLElement>;
	source: Nullable<HTMLElement>;
}

/** Gives a jsdom window the popover methods and the buttons that hide one. */
export function stubPopover( view: Window & typeof globalThis ): PopoverStub {
	const returnValue: PopoverStub = { shown: null, source: null };
	view.HTMLElement.prototype.showPopover = function( this: HTMLElement, options?: { source?: HTMLElement } ): void {
		if( this !== returnValue.shown ) {
			returnValue.shown = this;
			returnValue.source = options?.source ?? null;
		}
	};
	view.HTMLElement.prototype.hidePopover = function( this: HTMLElement ): void {
		if( this === returnValue.shown ) {
			returnValue.shown = null;
		}
	};
	view.document.addEventListener( 'click', ( e: Event ): void => {
		const control: Nullable<Element> = ( e.target as Element ).closest( '[popovertargetaction="hide"]' );
		if( control ) {
			view.document.getElementById( control.getAttribute( 'popovertarget' ) as string )?.hidePopover();
		}
	} );
	return returnValue;
}

/** Records the timers set from now on. The function returned stops them, and the recording. */
export function recordTimers(): () => void {
	const original: typeof setTimeout = globalThis.setTimeout;
	const timers: Array<ReturnType<typeof setTimeout>> = [];
	globalThis.setTimeout = ( ( handler: () => void, milliseconds?: number ): ReturnType<typeof setTimeout> => {
		const timer: ReturnType<typeof setTimeout> = original( handler, milliseconds );
		timers.push( timer );
		return timer;
	} ) as typeof setTimeout;
	return (): void => {
		globalThis.setTimeout = original;
		timers.forEach( ( timer: ReturnType<typeof setTimeout> ): void => clearTimeout( timer ) );
	};
}

/** Lets the panel finish what it has started. */
export async function settle( milliseconds: number = 20 ): Promise<void> {
	await new Promise<void>( ( resolve: () => void ): void => {
		setTimeout( resolve, milliseconds );
	} );
}
