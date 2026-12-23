import type { Undefinedable } from './types.js';

export type TextServiceType = 'openai' | 'anthropic';

export interface TextModel {
	id: string;
	levels?: string[];
	defaultLevel?: string;
}

export interface LevelOption {
	value: string;
	label: string;
	selected: boolean;
}

export interface LevelChoices {
	options: LevelOption[];
	disabled: boolean;
	note: string;
}

export type ModelLevels = Pick<TextModel, 'levels' | 'defaultLevel'>;

export const textTypeLabels: Readonly<Record<TextServiceType, string>> = {
	openai: 'OpenAI compatible',
	anthropic: 'Anthropic compatible'
};

const standardLevels: readonly string[] = [ 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max' ];
const modelDefaultLabel: string = 'Model default';
const unavailableText: string = 'Not available for this model';
const standardListNote: string = 'Standard list: the server gives no list for this model.';

/** The thinking level control for a model entry and the level held by its service. */
export function levelChoices( model: Undefinedable<TextModel>, level: string ): LevelChoices {
	const declared: Undefinedable<string[]> = model?.levels;
	const levels: readonly string[] = declared ?? standardLevels;
	const unavailable: boolean = 0 === levels.length;
	const disabled: boolean = unavailable && '' === level;
	const options: LevelOption[] = [ { value: '', label: disabled ? unavailableText : modelDefaultLabel, selected: '' === level } ];
	for( const value of levels ) {
		options.push( { value: value, label: value === model?.defaultLevel ? value + ' (default)' : value, selected: value === level } );
	}
	if( '' !== level && !levels.includes( level ) ) {
		options.push( { value: level, label: level + ' (not listed)', selected: true } );
	}
	let note: string = '';
	if( !declared ) {
		note = standardListNote;
	} else if( unavailable && !disabled ) {
		note = unavailableText;
	}
	return { options: options, disabled: disabled, note: note };
}

/** The name of a service, or its type, host and path while the name is empty. */
export function serviceName( service: { name: string; type: TextServiceType; url: string } ): string {
	let returnValue: string = service.name.trim();
	if( '' === returnValue ) {
		const address: Undefinedable<URL> = URL.canParse( service.url ) ? new URL( service.url ) : undefined;
		returnValue = address?.host ? `${ service.type }-${ address.host }${ address.pathname.replaceAll( '/', '-' ) }`.replace( /-+$/, '' ) : textTypeLabels[ service.type ];
	}
	return returnValue;
}

export function isRecord( value: unknown ): value is Record<string, unknown> {
	return 'object' === typeof value && !!value && !Array.isArray( value );
}

/** The levels declared by a reply or a model entry. */
export function parseLevels( payload: unknown ): ModelLevels {
	const returnValue: ModelLevels = {};
	const raw: Record<string, unknown> = isRecord( payload ) ? payload : {};
	if( Array.isArray( raw.levels ) ) {
		returnValue.levels = ( raw.levels as unknown[] ).filter( ( item: unknown ): item is string => 'string' === typeof item );
	}
	if( 'string' === typeof raw.defaultLevel ) {
		returnValue.defaultLevel = raw.defaultLevel;
	}
	return returnValue;
}

/** The entries of a models reply that carry a model id. */
export function parseModels( payload: unknown ): TextModel[] {
	const models: unknown = isRecord( payload ) ? payload.models : undefined;
	const returnValue: TextModel[] = [];
	if( Array.isArray( models ) ) {
		for( const item of models ) {
			if( isRecord( item ) && 'string' === typeof item.id ) {
				returnValue.push( { id: item.id, ...parseLevels( item ) } );
			}
		}
	}
	return returnValue;
}
