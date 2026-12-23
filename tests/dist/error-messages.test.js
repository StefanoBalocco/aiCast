import test from 'ava';
import { apiErrorMessages } from '#frontend/error-messages.js';
const fallback = 'Unable to save bands';
test('known structural messages with any row index pass through unchanged', (t) => {
    t.deepEqual(apiErrorMessages({ errors: ['bands[0].bandKey references an unknown band id', 'bands[7].style must be a non-empty string', 'themes[3] duplicates themes[1]: same band and themeKey'] }, fallback), [
        'bands[0].bandKey references an unknown band id',
        'bands[7].style must be a non-empty string',
        'themes[3] duplicates themes[1]: same band and themeKey'
    ]);
});
test('known fixed API messages pass through unchanged', (t) => {
    t.deepEqual(apiErrorMessages({ error: 'An enabled text service with a model is required to create a band' }, fallback), ['An enabled text service with a model is required to create a band']);
    t.deepEqual(apiErrorMessages({ errors: ['audio.api must be one of: acestep, acestep.cpp, audio.cpp', 'streamListen must differ from listen (same host and port)'] }, fallback), ['audio.api must be one of: acestep, acestep.cpp, audio.cpp', 'streamListen must differ from listen (same host and port)']);
});
test('text discovery messages pass through unchanged', (t) => {
    t.deepEqual(apiErrorMessages({ errors: ['Invalid text service type', 'Invalid levels request'] }, fallback), ['Invalid text service type', 'Invalid levels request']);
});
test('text service messages pass through unchanged', (t) => {
    const messages = [
        'text.services[0].type must be one of: openai, anthropic',
        'text.services[1].sessionHeader must be a boolean',
        'text.services[2].reasoningEffort must be one of: none, minimal, low, medium, high, xhigh, max',
        'text.services[3].reasoningEffort must be 1 to 32 letters, digits, hyphens or underscores'
    ];
    t.deepEqual(apiErrorMessages({ errors: messages }, fallback), messages);
});
test('request, row and service messages pass through unchanged', (t) => {
    const messages = [
        'Invalid request: expected a JSON object',
        'bands must be an array',
        'bands[0] must be an object',
        'bands[0].id must be 32 lowercase hex characters',
        'bands[1] duplicates bands[0]: same band id',
        'themes must be an array',
        'themes[0] must be an object',
        'text.services[0].enabled must be a boolean',
        'text.services[0].name must be a string',
        'text.services[1] duplicates text.services[0]: same type and address'
    ];
    t.deepEqual(apiErrorMessages({ errors: messages }, fallback), messages);
});
test('a unique submitted value never survives sanitization in any payload shape', (t) => {
    const uniqueKey = 'SENTINEL_' + 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
    const payloads = [
        { errors: [`bands[0].bandKey references unknown band id: "${uniqueKey}"`] },
        { error: `unknown band ${uniqueKey}` },
        { errors: ['bands[1].band references unknown bandKey: "' + uniqueKey + '"'] },
        { errors: [uniqueKey] },
        { error: uniqueKey },
        { errors: [`themes[0].band references unknown bandKey: "${uniqueKey}"`] }
    ];
    for (const payload of payloads) {
        const result = apiErrorMessages(payload, fallback);
        t.false(JSON.stringify(result).includes(uniqueKey), 'submitted value must never reach model error state');
        t.deepEqual(result, [fallback], 'unallowlisted messages collapse to the fixed fallback');
    }
});
test('server exception text never survives sanitization', (t) => {
    const result = apiErrorMessages({ error: 'TypeError: fetch failed at file:///srv/aicast/index.js:12:34' }, fallback);
    t.deepEqual(result, [fallback]);
});
test('malformed payloads collapse to the fixed fallback', (t) => {
    for (const payload of [null, undefined, 'oops', 42, [], { errors: 'nope' }, { error: 42 }, {}, { errors: [] }, { errors: [null, 42] }, { errors: [''] }]) {
        t.deepEqual(apiErrorMessages(payload, fallback), [fallback], `payload ${JSON.stringify(payload)} must yield the fallback`);
    }
});
test('mixed known and unknown entries sanitize independently', (t) => {
    const result = apiErrorMessages({ errors: ['bands[2].name must be a string', `leak: secret-value`] }, fallback);
    t.deepEqual(result, ['bands[2].name must be a string', fallback]);
});
test('fallback parameter is used verbatim per operation', (t) => {
    const themesFallback = 'Unable to save themes';
    t.deepEqual(apiErrorMessages({ error: 'anything' }, themesFallback), [themesFallback]);
    t.deepEqual(apiErrorMessages({ errors: ['themes[0].band references an unknown bandKey'] }, themesFallback), ['themes[0].band references an unknown bandKey']);
});
//# sourceMappingURL=error-messages.test.js.map