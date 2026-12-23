import { Failure } from './failure.js';
import { Llm } from './llm.js';
import { Log } from './log.js';
import { Reports } from './reports.js';
import { TextServices } from './services.js';
export class Shared {
    static _instance;
    _llm;
    _textService;
    _textErrors = [];
    constructor() { }
    static get instance() {
        return (Shared._instance ??= new Shared());
    }
    static applyConfig(store) {
        const instance = Shared.instance;
        instance._textErrors = [];
        instance._use(store);
    }
    _use(store) {
        const service = TextServices.usable(store.config.text);
        this._textService = service?.id;
        this._llm = undefined;
        if (service) {
            const client = new Llm(service, undefined, (reason) => this._disable(client, store, service, reason));
            this._llm = client;
        }
        return service;
    }
    _disable(client, store, service, reason) {
        if (client === this._llm) {
            this._llm = undefined;
            this._textService = undefined;
            this._report(service.id, reason);
            Log.line('llm', `${Log.clean(service.model)} disabled: tick Enabled in the panel to use it again`);
            store.disableTextService(service).then((disabled) => {
                if (disabled) {
                    this._report(service.id, reason);
                    if (!this._textService || service.id === this._textService) {
                        const next = this._use(store);
                        if (next) {
                            Log.line('llm', `${Log.clean(next.model)} takes over`);
                        }
                    }
                }
            }).catch((error) => {
                Log.line('llm', `saving the disabled service failed: ${Failure.describe(error)}`);
            });
        }
    }
    _report(service, reason) {
        this._textErrors = Reports.with(this._textErrors, { service, reason }, (entry) => entry.service);
    }
    get llm() {
        return this._llm;
    }
    get textService() {
        return this._textService;
    }
    get textErrors() {
        return this._textErrors;
    }
}
//# sourceMappingURL=shared.js.map