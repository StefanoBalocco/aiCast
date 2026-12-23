export const textTypeLabels = {
    openai: 'OpenAI compatible',
    anthropic: 'Anthropic compatible'
};
const standardLevels = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const modelDefaultLabel = 'Model default';
const unavailableText = 'Not available for this model';
const standardListNote = 'Standard list: the server gives no list for this model.';
export function levelChoices(model, level) {
    const declared = model?.levels;
    const levels = declared ?? standardLevels;
    const unavailable = 0 === levels.length;
    const disabled = unavailable && '' === level;
    const options = [{ value: '', label: disabled ? unavailableText : modelDefaultLabel, selected: '' === level }];
    for (const value of levels) {
        options.push({ value: value, label: value === model?.defaultLevel ? value + ' (default)' : value, selected: value === level });
    }
    if ('' !== level && !levels.includes(level)) {
        options.push({ value: level, label: level + ' (not listed)', selected: true });
    }
    let note = '';
    if (!declared) {
        note = standardListNote;
    }
    else if (unavailable && !disabled) {
        note = unavailableText;
    }
    return { options: options, disabled: disabled, note: note };
}
export function serviceName(service) {
    let returnValue = service.name.trim();
    if ('' === returnValue) {
        const address = URL.canParse(service.url) ? new URL(service.url) : undefined;
        returnValue = address?.host ? `${service.type}-${address.host}${address.pathname.replaceAll('/', '-')}`.replace(/-+$/, '') : textTypeLabels[service.type];
    }
    return returnValue;
}
export function isRecord(value) {
    return 'object' === typeof value && !!value && !Array.isArray(value);
}
export function parseLevels(payload) {
    const returnValue = {};
    const raw = isRecord(payload) ? payload : {};
    if (Array.isArray(raw.levels)) {
        returnValue.levels = raw.levels.filter((item) => 'string' === typeof item);
    }
    if ('string' === typeof raw.defaultLevel) {
        returnValue.defaultLevel = raw.defaultLevel;
    }
    return returnValue;
}
export function parseModels(payload) {
    const models = isRecord(payload) ? payload.models : undefined;
    const returnValue = [];
    if (Array.isArray(models)) {
        for (const item of models) {
            if (isRecord(item) && 'string' === typeof item.id) {
                returnValue.push({ id: item.id, ...parseLevels(item) });
            }
        }
    }
    return returnValue;
}
//# sourceMappingURL=text-services.js.map