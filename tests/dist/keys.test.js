import test from 'ava';
import { Keys } from '#dist/keys.js';
test('Keys.bandKey produces 32 lowercase hex chars', (t) => {
    const key = Keys.bandKey('test', 'en');
    t.is(key.length, 32);
    t.true(/^[0-9a-f]{32}$/.test(key));
});
test('Keys.bandKey is case and whitespace insensitive', (t) => {
    const key1 = Keys.bandKey('Dark Pop ', 'EN');
    const key2 = Keys.bandKey('dark pop', 'en');
    t.is(key1, key2);
});
test('different language produces different bandKey', (t) => {
    const key1 = Keys.bandKey('test', 'en');
    const key2 = Keys.bandKey('test', 'fr');
    t.not(key1, key2);
});
test('Keys.themeKey returns instrumental literal for missing prompt', (t) => {
    t.is(Keys.themeKey(undefined), 'instrumental');
    t.is(Keys.themeKey(''), 'instrumental');
    t.is(Keys.themeKey('   '), 'instrumental');
});
test('Keys.themeKey returns instrumental literal for literal instrumental', (t) => {
    const key = Keys.themeKey('instrumental');
    t.is(key.length, 32);
    t.true(/^[0-9a-f]{32}$/.test(key));
    t.is(Keys.themeKey(undefined), 'instrumental');
    t.is(Keys.themeKey(''), 'instrumental');
});
test('Keys.themeKey produces 32 lowercase hex chars for non-instrumental themes', (t) => {
    const key = Keys.themeKey('a song about rain');
    t.is(key.length, 32);
    t.true(/^[0-9a-f]{32}$/.test(key));
});
test('Keys.themeKey is case insensitive', (t) => {
    const key1 = Keys.themeKey('rain');
    const key2 = Keys.themeKey('RAIN');
    t.is(key1, key2);
});
test('Keys.bandKey with undefined or empty language equals key for en', (t) => {
    const keyUndefined = Keys.bandKey('test', undefined);
    const keyEmpty = Keys.bandKey('test', '');
    const keyEn = Keys.bandKey('test', 'en');
    t.is(keyUndefined, keyEn);
    t.is(keyEmpty, keyEn);
});
//# sourceMappingURL=keys.test.js.map