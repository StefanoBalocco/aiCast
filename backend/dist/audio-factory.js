import { AceStepClient, AceStepCppClient } from './acestep.js';
import { AudioCppClient } from './audiocpp.js';
export class AudioClientFactory {
    static create(config, fetchImpl, sleep) {
        let returnValue;
        if ('audio.cpp' === config.api) {
            returnValue = new AudioCppClient(config, fetchImpl);
        }
        else if ('acestep.cpp' === config.api) {
            returnValue = new AceStepCppClient(config, fetchImpl, sleep);
        }
        else {
            returnValue = new AceStepClient(config, fetchImpl, sleep);
        }
        return returnValue;
    }
}
//# sourceMappingURL=audio-factory.js.map