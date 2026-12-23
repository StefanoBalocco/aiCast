import Myopie from '@stefanobalocco/myopie.js';
import { activePanelTabId, nextPanelTabIndex, panelTabIds } from '#frontend/panel-nav.js';
import { apiErrorMessages } from '#frontend/error-messages.js';
import { isRecord, levelChoices, parseLevels, parseModels, serviceName, textTypeLabels } from '#frontend/text-services.js';
const displayDash = '—';
const defaultTextApi = 'auto';
const offAirText = 'Off air';
function displayOrDash(value) {
    return String(value || displayDash);
}
function isCountValue(value) {
    return 'number' === typeof value && Number.isSafeInteger(value) && 0 <= value;
}
function normalizeStatusView(status) {
    let returnValue;
    if (!status) {
        returnValue = {
            readyVisible: false,
            onAir: false,
            lampClass: 'lamp',
            airStateClass: 'air-state',
            airStateText: offAirText,
            listeners: 0,
            readyCount: 0,
            totalPlays: 0,
            generating: false,
            bandName: displayDash,
            title: displayDash,
            index: displayDash,
            textApi: defaultTextApi,
            textErrors: [],
            themeErrors: [],
            audioError: '',
            counts: []
        };
    }
    else {
        const onAir = status.onAir;
        returnValue = {
            readyVisible: true,
            onAir: onAir,
            lampClass: onAir ? 'lamp on' : 'lamp',
            airStateClass: onAir ? 'air-state on' : 'air-state',
            airStateText: onAir ? 'Live' : offAirText,
            listeners: status.listeners,
            readyCount: status.readyCount,
            totalPlays: status.totalPlays,
            generating: status.generating,
            bandName: displayOrDash(status.current?.bandName),
            title: displayOrDash(status.current?.title),
            index: displayOrDash(status.current?.index),
            textApi: status.textApi || defaultTextApi,
            textService: status.textService,
            textErrors: status.textErrors,
            themeErrors: status.themeErrors,
            audioError: status.audioError ? 'Last audio error: ' + status.audioError : '',
            counts: status.counts
        };
    }
    return returnValue;
}
const saveErrorMessages = {
    Bands: 'Unable to save bands',
    Themes: 'Unable to save themes',
    Endpoints: 'Unable to save endpoints',
    Generation: 'Unable to save settings',
    Stream: 'Unable to save stream listener'
};
const rendererSpecifier = document.body.dataset.panelRenderer ?? '#frontend/panel';
const rendererModule = await import(rendererSpecifier);
const render = rendererModule.default;
const initialTabs = [
    { id: 'tab-themes', tab: 'themes', controls: 'panel-themes', label: 'Themes', ariaLabel: 'Themes', unsavedClass: '', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
    { id: 'tab-bands', tab: 'bands', controls: 'panel-bands', label: 'Bands', ariaLabel: 'Bands', unsavedClass: '', ariaSelected: 'true', tabIndex: '0', panelClass: 'tab-panel' },
    { id: 'tab-endpoints', tab: 'endpoints', controls: 'panel-endpoints', label: 'Endpoints', ariaLabel: 'Endpoints', unsavedClass: '', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
    { id: 'tab-generation', tab: 'generation', controls: 'panel-generation', label: 'Generation', ariaLabel: 'Generation', unsavedClass: '', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
    { id: 'tab-stream', tab: 'stream', controls: 'panel-stream', label: 'Stream Listener', ariaLabel: 'Stream Listener', unsavedClass: '', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' }
];
const initialData = {
    status: normalizeStatusView(),
    errors: [],
    streamUrl: location.origin + '/stream',
    streamHost: '',
    streamPort: '',
    activeTab: 'bands',
    tabs: initialTabs,
    textService: -1,
    textView: {
        serviceOptions: [],
        serviceDisabled: true,
        modelPath: '',
        levelPath: '',
        modelOptions: [],
        modelDisabled: true,
        levelDefault: { value: '', label: '', selected: true },
        levelOptions: [],
        levelDisabled: true,
        levelNote: '',
        inUseNote: '',
        cards: []
    },
    models: [],
    modelsLoading: false,
    modelsError: '',
    audioView: {
        audioCpp: false,
        modelOptions: [],
        modelDisabled: true
    },
    audioModels: [],
    audioModelsLoading: false,
    audioModelsError: '',
    savingBands: false,
    savingThemes: false,
    savingEndpoints: false,
    savingGeneration: false,
    savingStream: false,
    savingBandsAria: 'false',
    savingThemesAria: 'false',
    savingEndpointsAria: 'false',
    savingGenerationAria: 'false',
    savingStreamAria: 'false',
    copyFeedback: '',
    question: { text: '', answer: '' },
    problems: [],
    listenText: 'Listen',
    noSavedBand: true
};
const m = new Myopie('#app', render, initialData);
let _pollSeq = 0;
let _savedText;
let _savedThemes = [];
async function load(saved) {
    try {
        const resp = await fetch('/api/config');
        const cfg = await resp.json();
        const previous = _serviceInUse();
        for (const service of cfg.text.services) {
            service.key = service.id;
        }
        const kept = panelTabIds.filter((tab) => tab !== saved && _unsaved(tab));
        const local = m.get('config');
        const textService = m.get('textService');
        const streamHost = m.get('streamHost');
        const streamPort = m.get('streamPort');
        _savedText = structuredClone(cfg.text);
        for (const theme of cfg.themes) {
            theme.identity = _themeIdentity(theme.band, theme.themeKey);
        }
        _savedThemes = cfg.themes.map((theme) => theme.identity);
        m.set('config', cfg, false);
        m.set('textService', cfg.text.services.findIndex((service) => service.id === cfg.text.active), false);
        m.set('streamHost', cfg.streamListen?.host ?? '', false);
        m.set('streamPort', cfg.streamListen?.port ?? '', false);
        for (const tab of panelTabIds) {
            _snapshots[tab] = _sendMark(tab);
        }
        if (kept.includes('themes')) {
            cfg.themes = local.themes;
        }
        if (kept.includes('bands')) {
            cfg.bands = local.bands;
        }
        if (kept.includes('endpoints')) {
            cfg.audio = local.audio;
            cfg.text = local.text;
            m.set('textService', textService, false);
        }
        for (const tab of ['themes', 'endpoints']) {
            if (!kept.includes(tab)) {
                _seenErrors[tab] = [];
            }
        }
        if (kept.includes('generation')) {
            cfg.stationName = local.stationName;
            cfg.listen = local.listen;
            cfg.generation = local.generation;
        }
        if (kept.includes('stream')) {
            m.set('streamHost', streamHost, false);
            m.set('streamPort', streamPort, false);
        }
        const current = _serviceInUse();
        const changed = _endpointsActivated && _requestMark(previous) !== _requestMark(current);
        if (changed && previous?.key !== current?.key) {
            _textDiscovery.clear();
        }
        _rebuild();
        void _audioDiscovery.run();
        if (changed) {
            void _textDiscovery.run();
        }
    }
    catch (error) {
        console.error('Failed to load config');
    }
}
function isPanelStatusCurrent(value) {
    return isRecord(value) &&
        'string' === typeof value.bandKey &&
        'string' === typeof value.themeKey &&
        'string' === typeof value.bandName &&
        'string' === typeof value.title &&
        isCountValue(value.index) &&
        isCountValue(value.position);
}
function isPanelStatusSlot(value) {
    return isRecord(value) &&
        'string' === typeof value.name &&
        isCountValue(value.plays) &&
        'boolean' === typeof value.enabled &&
        'boolean' === typeof value.live &&
        'boolean' === typeof value.next &&
        'boolean' === typeof value.nextForced;
}
function isPanelStatusCount(value) {
    return isRecord(value) &&
        'string' === typeof value.bandKey &&
        'string' === typeof value.style &&
        Array.isArray(value.slots) &&
        value.slots.every(isPanelStatusSlot);
}
function isPanelTextError(value) {
    return isRecord(value) && 'string' === typeof value.service && 'string' === typeof value.reason;
}
function isPanelThemeError(value) {
    return isRecord(value) && 'string' === typeof value.band && 'string' === typeof value.themeKey && 'string' === typeof value.reason;
}
function isPanelStatus(value) {
    return isRecord(value) &&
        Array.isArray(value.counts) &&
        value.counts.every(isPanelStatusCount) &&
        'boolean' === typeof value.onAir &&
        isCountValue(value.listeners) &&
        isCountValue(value.readyCount) &&
        isCountValue(value.totalPlays) &&
        'boolean' === typeof value.generating &&
        (!value.textApi || 'string' === typeof value.textApi) &&
        (!value.textService || 'string' === typeof value.textService) &&
        Array.isArray(value.textErrors) && value.textErrors.every(isPanelTextError) &&
        Array.isArray(value.themeErrors) && value.themeErrors.every(isPanelThemeError) &&
        (!value.audioError || 'string' === typeof value.audioError) &&
        (!value.current || isPanelStatusCurrent(value.current));
}
function _themeIdentity(band, themeKey) {
    return JSON.stringify([band, themeKey]);
}
const _seenErrors = { themes: [], endpoints: [] };
function _applyErrors(tab, errors, locate) {
    const marks = errors.map((error) => JSON.stringify(error));
    errors.forEach((error, index) => {
        if (!_seenErrors[tab].includes(marks[index])) {
            const [entry, saved] = locate(error);
            if (entry) {
                entry.enabled = false;
            }
            if (-1 !== saved) {
                _snapshotTurnedOff(tab, saved);
            }
        }
    });
    _seenErrors[tab] = marks;
}
function _applyStatusErrors(status) {
    const cfg = m.get('config');
    _applyErrors('endpoints', status.textErrors, (error) => [
        cfg.text.services.find((entry) => entry.id === error.service),
        _savedText.services.findIndex((entry) => entry.id === error.service)
    ]);
    _applyErrors('themes', status.themeErrors, (error) => {
        const identity = _themeIdentity(error.band, error.themeKey);
        return [cfg.themes.find((theme) => theme.identity === identity), _savedThemes.indexOf(identity)];
    });
}
async function poll() {
    const seq = ++_pollSeq;
    let status;
    let failed = false;
    try {
        const resp = await fetch('/api/status');
        if (resp.ok) {
            const data = await resp.json();
            if (isPanelStatus(data)) {
                status = data;
            }
            else {
                failed = true;
            }
        }
        else {
            failed = true;
        }
    }
    catch (error) {
        failed = true;
    }
    if (seq === _pollSeq) {
        if (failed) {
            console.error('Failed to poll status');
        }
        m.set('status', normalizeStatusView(status), false);
        _lastStatus = status;
        if (m.get('config')) {
            if (status) {
                _applyStatusErrors(status);
            }
            _refreshPlays();
            _decorateText();
            _markTabs();
        }
        _decorateProblems();
        m.render();
    }
}
let _lastStatus;
function _decorateProblems() {
    const status = _lastStatus;
    const problems = [];
    const report = (text, action = 'openEndpoints') => {
        problems.push({ text: text, action: action });
    };
    if (status) {
        if (status.audioError) {
            report('Audio: ' + status.audioError);
        }
        for (const error of status.textErrors) {
            const service = _savedText?.services.find((entry) => entry.id === error.service);
            report(`${service ? serviceName(service) : error.service} is off: ${error.reason}`);
        }
        if (!status.textService && 0 === status.textErrors.length) {
            report('No text service in use');
        }
        const themes = m.get('config')?.themes ?? [];
        const rows = status.themeErrors.map((error) => {
            const identity = _themeIdentity(error.band, error.themeKey);
            return themes.findIndex((theme) => theme.identity === identity);
        });
        const shown = rows.filter((row) => -1 !== row);
        if (0 < shown.length) {
            const reason = status.themeErrors[rows.lastIndexOf(shown[shown.length - 1])].reason;
            const numbers = shown.toSorted((a, b) => a - b).map((row) => row + 1).join(', ');
            report(`${1 === shown.length ? `Theme ${numbers} is` : `Themes ${numbers} are`} off: ${reason}`, 'openThemes');
        }
    }
    m.set('problems', problems, false);
}
function _savedBands(cfg) {
    return cfg.bands.filter((band) => Boolean(band.bandKey));
}
function _decorate() {
    const cfg = m.get('config');
    const savedBands = _savedBands(cfg);
    m.set('noSavedBand', 0 === savedBands.length, false);
    cfg.themes.forEach((theme, iL1) => {
        theme.options = savedBands.map((b) => ({
            value: b.bandKey,
            label: b.name || b.style || ('Band ' + b.bandKey.substring(0, 8)),
            selected: b.bandKey === theme.band
        }));
        theme.audioDurationPlaceholder = cfg.generation.audioDuration;
        theme.moveUpDisabled = 0 === iL1;
        theme.moveDownDisabled = iL1 === cfg.themes.length - 1;
    });
    cfg.bands.forEach((band, iL1) => {
        band.isNew = !band.bandKey;
        band.cardClass = band.isNew ? 'band-card band-new' : 'band-card';
        band.moveUpDisabled = 0 === iL1;
        band.moveDownDisabled = iL1 === cfg.bands.length - 1;
    });
    _refreshPlays();
}
let _tabInitDone = false;
function _rebuild() {
    const cfg = m.get('config');
    _discoverEndpointsOnce();
    if (!_tabInitDone) {
        m.set('activeTab', 0 < cfg.bands.length ? 'themes' : 'bands', false);
        _tabInitDone = true;
    }
    _applyTabState(activePanelTabId(m));
    _decorate();
    const sl = cfg.streamListen;
    let streamUrl;
    if (sl?.port) {
        streamUrl = location.protocol + '//' + location.hostname + ':' + sl.port + '/stream';
    }
    else {
        streamUrl = location.origin + '/stream';
    }
    m.set('streamUrl', streamUrl, false);
    _decorateText();
    _decorateAudio();
    _decorateProblems();
    _markTabs();
    m.render();
}
function _refreshPlays() {
    const cfg = m.get('config');
    const status = m.get('status');
    for (const theme of cfg.themes) {
        const slot = _lookupSlot(theme, cfg, status);
        theme.plays = slot.plays;
        theme.ribbonLive = slot.live;
        theme.ribbonNext = slot.next;
        theme.songIndex = slot.plays + 1;
        const error = status.themeErrors.find((entry) => theme.identity === _themeIdentity(entry.band, entry.themeKey));
        theme.errorNote = error && !theme.enabled ? 'Disabled after an error: ' + error.reason : '';
        theme.enabledClass = theme.enabled ? 'switch on' : 'switch';
        theme.ariaPressed = theme.enabled ? 'true' : 'false';
        theme.nextBtnClass = slot.nextForced ? 'pure-button next-btn active' : 'pure-button next-btn';
        theme.nextAriaPressed = slot.nextForced ? 'true' : 'false';
    }
    m.set('config', cfg, false);
}
function _themeName(theme) {
    return theme.prompt?.trim() ? theme.prompt : '[instrumental]';
}
function _lookupSlot(theme, cfg, status) {
    const band = cfg.bands.find((b) => b.bandKey === theme.band);
    const match = status.counts.find((c) => c.bandKey === band?.bandKey);
    return match?.slots.find((s) => s.name === _themeName(theme)) ?? { plays: 0, live: false, next: false, nextForced: false };
}
let _endpointsActivated = false;
function _discoverEndpointsOnce() {
    if (!_endpointsActivated) {
        const cfg = m.get('config');
        const current = activePanelTabId(m);
        if (cfg && 'endpoints' === current) {
            _endpointsActivated = true;
            void _textDiscovery.run();
        }
    }
}
function _applyTabState(tab) {
    const currentTabs = m.get('tabs').map((entry) => {
        const active = entry.tab === tab;
        return {
            ...entry,
            ariaSelected: active ? 'true' : 'false',
            tabIndex: active ? '0' : '-1',
            panelClass: active ? 'tab-panel' : 'tab-panel hidden'
        };
    });
    m.set('tabs', currentTabs, false);
}
function _activateTab(tab, focus) {
    const current = activePanelTabId(m);
    if (tab !== current) {
        m.set('activeTab', tab, false);
        _applyTabState(tab);
        m.render();
    }
    if (focus) {
        _focusTab(tab);
    }
    if ('endpoints' === tab) {
        _discoverEndpointsOnce();
    }
}
function _focusTab(tab) {
    document.querySelector('[data-tab="' + tab + '"]')?.focus();
}
function _setSaving(name, value) {
    m.set('saving' + name, value, false);
    m.set('saving' + name + 'Aria', value ? 'true' : 'false', false);
}
function _submittedKey(endpoint) {
    return endpoint.apiKeySet && !endpoint.apiKey ? undefined : endpoint.apiKey;
}
function removeAudioKey() {
    m.set('config/audio/apiKey', '', false);
    m.set('config/audio/apiKeySet', false, false);
    _audioDiscovery.schedule();
    _renderAudio();
}
let _newServiceCount = 0;
function _serviceInUse() {
    const cfg = m.get('config');
    return cfg?.text?.services[m.get('textService')];
}
function _requestMark(service) {
    return JSON.stringify([service?.key, service?.type, service?.url, service?.apiKey, service?.apiKeySet]);
}
function _discoveryBody(service) {
    return { id: service.id, type: service.type, url: service.url, apiKey: _submittedKey(service) };
}
function _decorateText() {
    const cfg = m.get('config');
    const index = m.get('textService');
    const inUse = cfg.text.services[index];
    const status = m.get('status');
    const used = status.textService === _savedText.active ? undefined : _savedText.services.find((entry) => entry.id === status.textService);
    const models = m.get('models');
    const model = inUse?.model ?? '';
    const ids = models.map((entry) => entry.id);
    if ('' !== model && !ids.includes(model)) {
        ids.push(model);
    }
    const choices = levelChoices(models.find((entry) => entry.id === model), inUse?.reasoningEffort ?? '');
    const path = inUse ? 'config/text/services/' + index : '';
    const view = {
        serviceOptions: cfg.text.services.map((service) => ({
            value: service.key,
            label: (service.enabled ? '' : '(disabled) ') + serviceName(service),
            selected: service === inUse
        })),
        serviceDisabled: !inUse,
        modelPath: path && path + '/model',
        levelPath: path && path + '/reasoningEffort',
        modelOptions: ids.map((id) => ({ value: id, label: id, selected: id === model })),
        modelDisabled: !inUse || true === m.get('modelsLoading'),
        levelDefault: choices.options[0],
        levelOptions: choices.options.slice(1),
        levelDisabled: !inUse || choices.disabled,
        levelNote: inUse ? choices.note : '',
        inUseNote: used ? `In use now: ${serviceName(used)} (${used.model})` : '',
        cards: cfg.text.services.map((service) => {
            const label = serviceName(service);
            const error = status.textErrors.find((entry) => entry.service === service.id);
            return {
                key: service.key,
                enabled: service.enabled,
                errorNote: error && !service.enabled ? 'Disabled after an error: ' + error.reason : '',
                name: service.name,
                namePlaceholder: serviceName({ ...service, name: '' }),
                type: service.type,
                url: service.url,
                apiKeySet: service.apiKeySet,
                sessionHeader: true === service.sessionHeader,
                typeOptions: Object.entries(textTypeLabels).map(([value, text]) => ({ value: value, label: text, selected: value === service.type })),
                removeLabel: 'Remove service ' + label,
                removeKeyLabel: 'Remove key of ' + label
            };
        })
    };
    m.set('textView', view, false);
}
function _renderText() {
    _decorateText();
    _markTabs();
    m.render();
}
function _useService(index) {
    m.set('textService', index, false);
    _textDiscovery.clear();
    _renderText();
    void _textDiscovery.run();
}
function addService() {
    const cfg = m.get('config');
    _newServiceCount++;
    cfg.text.services.push({ key: 'new-' + _newServiceCount, enabled: true, name: '', type: 'openai', url: '', model: '', apiKeySet: false });
    if (1 === cfg.text.services.length) {
        _useService(0);
    }
    else {
        _renderText();
    }
}
function removeService(idx) {
    const cfg = m.get('config');
    const inUse = m.get('textService');
    cfg.text.services.splice(idx, 1);
    if (idx === inUse) {
        _useService(0 < cfg.text.services.length ? 0 : -1);
    }
    else {
        m.set('textService', idx < inUse ? inUse - 1 : inUse, false);
        _renderText();
    }
}
function removeServiceKey(idx) {
    const service = m.get('config').text.services[idx];
    service.apiKey = '';
    service.apiKeySet = false;
    if (idx === m.get('textService')) {
        _textDiscovery.schedule();
    }
    _renderText();
}
function _editService(idx, field, value, committed) {
    const values = m.get('config').text.services[idx];
    const changed = value !== (values[field] ?? '');
    const inUse = idx === m.get('textService');
    values[field] = value;
    if (changed && 'type' === field && inUse) {
        _textDiscovery.clear();
    }
    if (inUse && ((changed && ('url' === field || 'type' === field)) || (committed && 'apiKey' === field))) {
        _textDiscovery.schedule();
    }
    _renderText();
}
function _dropUnlistedLevel(service, model) {
    if (model?.levels && service.reasoningEffort && !model.levels.includes(service.reasoningEffort)) {
        service.reasoningEffort = '';
    }
}
function _chooseModel() {
    const service = _serviceInUse();
    _dropUnlistedLevel(service, m.get('models').find((entry) => entry.id === service.model));
    _renderText();
    void requestLevels(true);
}
function _send(method, url, body) {
    return fetch(url, { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
function _discovery(name, url, body, mark, apply, render) {
    let timer;
    let lastToken = 0;
    const clear = () => {
        lastToken++;
        clearTimeout(timer);
        m.set(name, [], false);
        m.set(name + 'Loading', false, false);
        m.set(name + 'Error', '', false);
    };
    const run = async () => {
        const request = body();
        if (!request) {
            clear();
            render();
        }
        else {
            lastToken++;
            const token = lastToken;
            const asked = mark();
            const current = () => token === lastToken && asked === mark();
            m.set(name + 'Loading', true, false);
            m.set(name + 'Error', '', false);
            render();
            try {
                const resp = await _send('POST', url, request);
                const data = await resp.json();
                if (current()) {
                    if (resp.ok) {
                        apply(data);
                    }
                    else {
                        m.set(name + 'Error', 'Model discovery failed', false);
                    }
                }
            }
            catch (error) {
                if (current()) {
                    m.set(name + 'Error', 'Model discovery failed', false);
                }
            }
            finally {
                if (token === lastToken) {
                    m.set(name + 'Loading', false, false);
                }
                render();
            }
        }
    };
    const schedule = () => {
        lastToken++;
        clearTimeout(timer);
        timer = setTimeout(() => {
            void run();
        }, 400);
    };
    return { clear: clear, schedule: schedule, run: run };
}
const _textDiscovery = _discovery('models', '/api/text/models', () => {
    const service = _serviceInUse();
    return service?.url.trim() ? _discoveryBody(service) : undefined;
}, () => _requestMark(_serviceInUse()), (data) => {
    const list = parseModels(data);
    const inUse = _serviceInUse();
    m.set('models', list, false);
    if (inUse.model && 0 < list.length && !list.some((entry) => entry.id === inUse.model)) {
        inUse.model = '';
    }
    void requestLevels(false);
}, _renderText);
function _audioConfig() {
    return m.get('config').audio;
}
function _parseAudioModels(payload) {
    const models = isRecord(payload) ? payload.models : undefined;
    return Array.isArray(models) ? models.filter((item) => isRecord(item) && 'string' === typeof item.id) : [];
}
function _decorateAudio() {
    const audio = _audioConfig();
    const models = m.get('audioModels');
    const ids = models.map((entry) => entry.id);
    if (audio.model && !ids.includes(audio.model)) {
        ids.push(audio.model);
    }
    const audioCpp = 'audio.cpp' === audio.api;
    const view = {
        audioCpp: audioCpp,
        modelOptions: ids.map((id) => ({ value: id, label: id, selected: id === audio.model })),
        modelDisabled: true === m.get('audioModelsLoading')
    };
    m.set('audioView', view, false);
}
function _renderAudio() {
    _decorateAudio();
    _markTabs();
    m.render();
}
const _audioDiscovery = _discovery('audioModels', '/api/audio/models', () => {
    const audio = _audioConfig();
    return 'audio.cpp' === audio.api && audio.url.trim() ? { url: audio.url, apiKey: _submittedKey(audio) } : undefined;
}, () => {
    const audio = _audioConfig();
    return JSON.stringify([audio.api, audio.url, audio.apiKey, audio.apiKeySet]);
}, (data) => {
    m.set('audioModels', _parseAudioModels(data), false);
}, _renderAudio);
function _editAudio(path, changed, committed) {
    if ((changed && (path.endsWith('/url') || path.endsWith('/api'))) || (committed && path.endsWith('/apiKey'))) {
        _audioDiscovery.schedule();
    }
    _renderAudio();
}
async function requestLevels(chosen) {
    const service = _serviceInUse();
    const entry = m.get('models').find((item) => item.id === service?.model);
    if (service && entry && !entry.levels) {
        const mark = _requestMark(service);
        try {
            const resp = await _send('POST', '/api/text/levels', { ..._discoveryBody(service), model: entry.id });
            const levels = parseLevels(await resp.json());
            const inUse = _serviceInUse();
            const target = m.get('models').find((item) => item.id === entry.id);
            if (resp.ok && mark === _requestMark(inUse) && entry.id === inUse?.model && target) {
                Object.assign(target, levels);
                if (chosen) {
                    _dropUnlistedLevel(inUse, target);
                }
                _renderText();
            }
        }
        catch (error) {
            console.error('Failed to load thinking levels');
        }
    }
}
const _bodies = {
    themes: () => ({
        themes: m.get('config').themes.map((t) => {
            const entry = { band: t.band, prompt: t.prompt, enabled: t.enabled };
            if (t.audioDuration) {
                entry.audioDuration = Number(t.audioDuration);
            }
            return entry;
        })
    }),
    bands: () => ({
        bands: m.get('config').bands.map((b) => ({
            bandKey: b.bandKey,
            name: b.name,
            style: b.style,
            description: b.description,
            language: b.language
        }))
    }),
    endpoints: () => {
        const cfg = m.get('config');
        const inUse = _serviceInUse();
        return {
            audio: { ...cfg.audio, apiKey: _submittedKey(cfg.audio) },
            text: {
                active: inUse ? inUse.id ?? m.get('textService') : '',
                services: cfg.text.services.map((service) => ({
                    id: service.id,
                    enabled: service.enabled,
                    name: service.name,
                    type: service.type,
                    url: service.url,
                    apiKey: _submittedKey(service),
                    model: service.model,
                    reasoningEffort: service.reasoningEffort || undefined,
                    sessionHeader: service.sessionHeader || undefined
                }))
            }
        };
    },
    generation: () => {
        const cfg = m.get('config');
        return {
            stationName: cfg.stationName,
            listen: cfg.listen,
            generation: {
                audioDuration: cfg.generation.audioDuration,
                inferenceSteps: cfg.generation.inferenceSteps && Number(cfg.generation.inferenceSteps),
                quality: cfg.generation.quality && Number(cfg.generation.quality),
                lookahead: cfg.generation.lookahead,
                disableRejectedThemes: true === cfg.generation.disableRejectedThemes
            }
        };
    },
    stream: () => {
        const host = m.get('streamHost');
        const port = m.get('streamPort');
        return { streamListen: ('' !== host && '' !== port) ? { host: host, port: Number(port) } : null };
    }
};
async function _save(name, url) {
    const tab = name.toLowerCase();
    const payload = _bodies[tab]();
    m.set('errors', []);
    _setSaving(name, true);
    m.render();
    try {
        const resp = await _send('PUT', url, payload);
        if (resp.ok) {
            await load(tab);
        }
        else {
            const data = await resp.json();
            m.set('errors', apiErrorMessages(data, saveErrorMessages[name]));
        }
    }
    catch (error) {
        m.set('errors', [saveErrorMessages[name]]);
    }
    finally {
        _setSaving(name, false);
        m.render();
    }
}
const _snapshots = {};
function _sendMark(tab) {
    const keys = 'endpoints' === tab ? m.get('config').text.services.map((service) => service.apiKeySet) : undefined;
    return JSON.stringify([_bodies[tab](), keys], (_key, value) => '' === value ? undefined : value);
}
function _unsaved(tab) {
    return !!_snapshots[tab] && _snapshots[tab] !== _sendMark(tab);
}
function _snapshotTurnedOff(tab, index) {
    const snapshot = JSON.parse(_snapshots[tab]);
    const entries = snapshot[0].themes ?? snapshot[0].text.services;
    entries[index].enabled = false;
    _snapshots[tab] = JSON.stringify(snapshot);
}
function _markTabs() {
    const stale = m.get('tabs').filter((entry) => _unsaved(entry.tab) === ('' === entry.unsavedClass));
    for (const entry of stale) {
        const unsaved = '' === entry.unsavedClass;
        entry.unsavedClass = unsaved ? 'unsaved' : '';
        entry.ariaLabel = unsaved ? entry.label + ', unsaved changes' : entry.label;
    }
    return 0 < stale.length;
}
function _renderMarks() {
    if (_markTabs()) {
        m.render();
    }
}
window.addEventListener('beforeunload', (e) => {
    if (panelTabIds.some(_unsaved)) {
        e.preventDefault();
        e.returnValue = '';
    }
});
let _onYes;
function _ask(button, text, answer, onYes) {
    _onYes = onYes;
    m.set('question', { text: text, answer: answer }, false);
    m.render();
    const question = document.getElementById('question');
    question.hidePopover();
    question.showPopover({ source: button });
}
function answerYes() {
    document.getElementById('question').hidePopover();
    _onYes();
}
function addBand() {
    const cfg = m.get('config');
    cfg.bands = [...cfg.bands, { style: '', name: '', description: '', language: 'en' }];
    m.set('config', cfg);
    _activateTab('bands', false);
    _rebuild();
}
function removeBand(idx, button) {
    const band = m.get('config').bands[idx];
    _ask(button, 'Remove this band and all its themes?', 'Remove', () => {
        const cfg = m.get('config');
        cfg.bands = cfg.bands.filter((entry) => band.bandKey ? entry.bandKey !== band.bandKey : entry !== band);
        if (band.bandKey) {
            cfg.themes = cfg.themes.filter((t) => t.band !== band.bandKey);
        }
        m.set('config', cfg);
        if (0 === cfg.bands.length) {
            _activateTab('bands', false);
        }
        _rebuild();
    });
}
function addTheme() {
    const cfg = m.get('config');
    cfg.themes = [...cfg.themes, { band: _savedBands(cfg)[0].bandKey, prompt: '', enabled: true }];
    m.set('config', cfg);
    _rebuild();
}
function removeTheme(idx) {
    const cfg = m.get('config');
    cfg.themes = cfg.themes.filter((_theme, iL1) => iL1 !== idx);
    m.set('config', cfg);
    _rebuild();
}
function toggleTheme(idx) {
    const cfg = m.get('config');
    cfg.themes[idx].enabled = !cfg.themes[idx].enabled;
    m.set('config', cfg);
    _decorate();
    m.render();
}
async function _postAndPoll(url, body, failure) {
    try {
        const resp = await _send('POST', url, body);
        if (resp.ok) {
            await poll();
        }
        else {
            console.error(failure);
        }
    }
    catch (error) {
        console.error(failure);
    }
}
function resetTheme(idx, button) {
    const theme = m.get('config').themes[idx];
    const body = { band: theme.band, theme: theme.prompt || '' };
    _ask(button, `Reset play counter for "${_themeName(theme)}"?`, 'Reset', () => {
        void _postAndPoll('/api/reset', body, 'Reset failed');
    });
}
function setNext(idx) {
    const cfg = m.get('config');
    const theme = cfg.themes[idx];
    const slot = _lookupSlot(theme, cfg, m.get('status'));
    void _postAndPoll('/api/next', slot.nextForced ? {} : { band: theme.band, theme: theme.prompt || '' }, 'Set next failed');
}
function resetAll(_idx, button) {
    _ask(button, 'Reset all play counters?', 'Reset', () => {
        void _postAndPoll('/api/reset', {}, 'Reset failed');
    });
}
function resetTotalPlays(_idx, button) {
    _ask(button, 'Reset songs played counter?', 'Reset', () => {
        void _postAndPoll('/api/totalplays/reset', {}, 'Reset failed');
    });
}
let _dragSourceIdx;
function _onDragStart(e) {
    const target = e.target;
    const handle = target.closest('[data-drag-handle]');
    if (handle) {
        const row = handle.closest('[data-idx]');
        if (row) {
            _dragSourceIdx = Number(row.dataset.idx);
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(_dragSourceIdx));
            }
        }
    }
}
function _onDragOver(e) {
    const target = e.target;
    const row = target.closest('[data-idx]');
    if (row) {
        e.preventDefault();
    }
}
function _move(items, from, to) {
    items.splice(to, 0, ...items.splice(from, 1));
    m.set('config', m.get('config'));
    _decorate();
    _decorateProblems();
    m.render();
}
function _onDrop(e) {
    const target = e.target;
    const row = target.closest('[data-idx]');
    if (row) {
        const targetIdx = Number(row.dataset.idx);
        if (undefined !== _dragSourceIdx && _dragSourceIdx !== targetIdx) {
            _move(m.get('config').themes, _dragSourceIdx, targetIdx);
            _dragSourceIdx = undefined;
            _renderMarks();
        }
    }
}
function _onDragEnd() {
    _dragSourceIdx = undefined;
}
function moveRow(idx, direction, coll) {
    _move(m.get('config')[coll], idx, idx + direction);
}
function _inputValue(target) {
    const input = target;
    let returnValue = input.value;
    if ('checkbox' === input.type) {
        returnValue = input.checked;
    }
    else if ('number' === input.type && '' !== input.value) {
        returnValue = Number(input.value);
    }
    return returnValue;
}
function _onFormEvent(target, committed) {
    const path = target.dataset.path;
    if ('text-service' === target.getAttribute('name')) {
        const cfg = m.get('config');
        const key = target.value;
        const index = cfg.text.services.findIndex((service) => service.key === key);
        if (index !== m.get('textService')) {
            _useService(index);
        }
    }
    else if (path) {
        const value = _inputValue(target);
        const changed = value !== (m.get(path) ?? '');
        m.set(path, value, false);
        if (path.startsWith('config/text/')) {
            if (changed && path.endsWith('/model')) {
                _chooseModel();
            }
            else {
                _renderText();
            }
        }
        else if (path.startsWith('config/audio/')) {
            _editAudio(path, changed, committed);
        }
    }
    else {
        const field = target.dataset.field;
        const row = target.closest('[data-idx]');
        const collection = target.closest('[data-collection]');
        if (field && row && collection) {
            const idx = Number(row.dataset.idx);
            const coll = collection.dataset.collection ?? '';
            if ('bands' === coll) {
                const value = _inputValue(target);
                m.set('config/bands/' + idx + '/' + field, value, false);
            }
            else if ('services' === coll) {
                const input = target;
                _editService(idx, field, 'checkbox' === input.type ? input.checked : input.value, committed);
            }
            else if ('themes' === coll) {
                const cfg = m.get('config');
                cfg.themes[idx][field] = target.value;
                m.set('config', cfg, false);
                if (committed && ('band' === field || 'prompt' === field)) {
                    _decorate();
                    m.render();
                }
            }
        }
    }
    _renderMarks();
}
m.handlersPermanentAdd('#app', 'input', (e) => {
    _onFormEvent(e.target, false);
});
m.handlersPermanentAdd('#app', 'change', (e) => {
    _onFormEvent(e.target, true);
});
const actions = {
    saveBands: () => _save('Bands', '/api/bands'),
    saveThemes: () => _save('Themes', '/api/themes'),
    saveEndpoints: () => _save('Endpoints', '/api/settings'),
    saveGeneration: () => _save('Generation', '/api/settings'),
    saveStream: () => _save('Stream', '/api/settings'),
    openThemes: () => _activateTab('themes', false),
    openEndpoints: () => _activateTab('endpoints', false),
    toggleListen: toggleListen,
    refreshModels: () => _textDiscovery.run(),
    refreshAudioModels: () => _audioDiscovery.run(),
    removeAudioKey: removeAudioKey,
    addService: addService,
    removeService: removeService,
    removeServiceKey: removeServiceKey,
    copyStream: copyStream,
    answerYes: answerYes,
    addBand: addBand,
    removeBand: removeBand,
    addTheme: addTheme,
    removeTheme: removeTheme,
    toggleTheme: toggleTheme,
    resetTheme: resetTheme,
    setNext: setNext,
    resetAll: resetAll,
    resetTotalPlays: resetTotalPlays,
    moveThemeUp: (idx) => moveRow(idx, -1, 'themes'),
    moveThemeDown: (idx) => moveRow(idx, 1, 'themes'),
    moveBandUp: (idx) => moveRow(idx, -1, 'bands'),
    moveBandDown: (idx) => moveRow(idx, 1, 'bands')
};
m.handlersPermanentAdd('#app', 'click', (e) => {
    const target = e.target;
    const tab = target.closest('[data-tab]');
    if (tab) {
        const requested = tab.dataset.tab ?? '';
        const tabId = panelTabIds.find((candidate) => candidate === requested);
        if (tabId) {
            _activateTab(tabId, false);
        }
    }
    else {
        const btn = target.closest('[data-action]');
        if (btn) {
            const row = btn.closest('[data-idx]');
            void actions[btn.dataset.action](Number(row?.dataset.idx), btn);
            _renderMarks();
        }
    }
});
const appEl = document.getElementById('app');
appEl.addEventListener('keydown', (e) => {
    if (e.target.closest('[data-tab]')) {
        const next = nextPanelTabIndex(e.key, panelTabIds.indexOf(activePanelTabId(m)));
        if (undefined !== next) {
            e.preventDefault();
            _activateTab(panelTabIds[next], true);
        }
    }
});
appEl.addEventListener('dragstart', _onDragStart);
appEl.addEventListener('dragover', _onDragOver);
appEl.addEventListener('drop', _onDrop);
appEl.addEventListener('dragend', _onDragEnd);
let _player;
function _setListenText(text) {
    m.set('listenText', text, false);
    m.render();
}
function _stopListening() {
    const player = _player;
    _player = undefined;
    player.pause();
    player.removeAttribute('src');
    player.load();
    _setListenText('Listen');
}
function toggleListen() {
    if (_player) {
        _stopListening();
    }
    else {
        const player = new Audio(m.get('streamUrl'));
        const stop = (failure) => {
            if (player === _player) {
                _stopListening();
                if (failure) {
                    _showFeedback(failure);
                }
            }
        };
        const fail = () => stop('Cannot play the stream');
        _player = player;
        player.addEventListener('error', fail);
        player.addEventListener('ended', () => stop());
        player.play().catch(fail);
        _setListenText('Stop');
    }
}
let _copyFeedbackTimer;
async function copyStream() {
    const url = m.get('streamUrl');
    let copied = false;
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(url);
            copied = true;
        }
    }
    catch (error) {
        copied = false;
    }
    if (!copied) {
        copied = _fallbackCopy(url);
    }
    if (copied) {
        _showFeedback('Stream URL copied');
    }
    else {
        _showFeedback('Copy failed — select the URL manually');
    }
}
function _fallbackCopy(text) {
    let returnValue = false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    try {
        document.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, text.length);
        if (document.execCommand('copy')) {
            returnValue = true;
        }
    }
    catch (error) {
        returnValue = false;
    }
    finally {
        if (textarea.parentNode) {
            textarea.parentNode.removeChild(textarea);
        }
    }
    return returnValue;
}
function _showFeedback(message) {
    clearTimeout(_copyFeedbackTimer);
    m.set('copyFeedback', message, false);
    m.render();
    _copyFeedbackTimer = setTimeout(() => {
        m.set('copyFeedback', '', false);
        m.render();
    }, 2500);
}
m.hooksInitAddPre(() => {
    void load();
});
m.hooksRenderAddPost(() => {
    if (m.get('config')) {
        _syncControls();
    }
});
function _syncControls() {
    const cfg = m.get('config');
    const view = m.get('textView');
    const sync = (selector, value, parent = document) => {
        const control = parent.querySelector(selector);
        if (control && control.value !== value) {
            control.value = value;
        }
    };
    const chosen = (options) => options.find((option) => option.selected)?.value ?? '';
    sync('[data-path="config/audio/api"]', cfg.audio.api);
    sync('select[name="audio-model"]', cfg.audio.model);
    sync('[data-path="config/generation/inferenceSteps"]', String(cfg.generation.inferenceSteps ?? ''));
    sync('[data-path="config/generation/quality"]', String(cfg.generation.quality ?? ''));
    const rejected = document.querySelector('input[name="gen-disable-rejected"]');
    if (rejected) {
        rejected.checked = true === cfg.generation.disableRejectedThemes;
    }
    sync('select[name="text-service"]', chosen(view.serviceOptions));
    sync('select[name="text-model"]', chosen(view.modelOptions));
    sync('select[name="text-level"]', chosen(view.levelOptions));
    for (const row of document.querySelectorAll('[data-collection="themes"] [data-idx]')) {
        const theme = cfg.themes[Number(row.dataset.idx)];
        sync('[data-field="band"]', theme.band, row);
        sync('[data-field="audioDuration"]', String(theme.audioDuration ?? ''), row);
        sync('[data-field="prompt"]', theme.prompt ?? '', row);
    }
    for (const row of document.querySelectorAll('[data-collection="bands"] [data-idx]')) {
        const band = cfg.bands[Number(row.dataset.idx)];
        sync('[data-field="name"]', band.name, row);
        sync('[data-field="language"]', band.language ?? '', row);
        sync('[data-field="style"]', band.style, row);
        sync('[data-field="description"]', band.description, row);
    }
    const rows = document.querySelectorAll('[data-collection="services"] [data-idx]');
    for (const row of rows) {
        const service = cfg.text.services[Number(row.dataset.idx)];
        sync('[data-field="name"]', service.name, row);
        sync('[data-field="type"]', service.type, row);
        sync('[data-field="url"]', service.url, row);
        sync('[data-field="apiKey"]', service.apiKey ?? '', row);
        row.querySelector('[data-field="enabled"]').checked = service.enabled;
        row.querySelector('[data-field="sessionHeader"]').checked = true === service.sessionHeader;
    }
}
setInterval(() => {
    void poll();
}, 5000);
void poll();
//# sourceMappingURL=app.js.map