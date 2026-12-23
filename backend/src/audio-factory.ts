import type { AudioEndpointConfig } from './keys.js';
import { AceStepClient, AceStepCppClient } from './acestep.js';
import type { AudioClient } from './audio.js';
import { AudioCppClient } from './audiocpp.js';

export class AudioClientFactory {
	public static create( config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: ( ms: number ) => Promise<void> ): AudioClient {
		let returnValue: AudioClient;

		if( 'audio.cpp' === config.api ) {
			returnValue = new AudioCppClient( config, fetchImpl );
		} else if( 'acestep.cpp' === config.api ) {
			returnValue = new AceStepCppClient( config, fetchImpl, sleep );
		} else {
			returnValue = new AceStepClient( config, fetchImpl, sleep );
		}

		return returnValue;
	}
}
