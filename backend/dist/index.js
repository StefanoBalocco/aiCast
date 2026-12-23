import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { ConfigStore } from './config.js';
import { StateStore } from './state.js';
import { Library } from './library.js';
import { Generator } from './generator.js';
import { Broadcaster } from './broadcaster.js';
import { createSongProvider } from './provider.js';
import { Routes } from './routes.js';
import { Shared } from './shared.js';
import MP3Tag from 'mp3tag.js';
import { AsyncQueue } from './queue.js';
export class Daemon {
    static configPathFromArgv(argv) {
        let returnValue = './config.json';
        const cL1 = argv.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            if ('--config' === argv[iL1]) {
                if (iL1 + 1 < cL1) {
                    returnValue = argv[iL1 + 1];
                }
                else {
                    throw new Error('--config requires a path argument');
                }
            }
            else if (argv[iL1].startsWith('--config=')) {
                const configPath = argv[iL1].substring('--config='.length);
                if (0 !== configPath.length) {
                    returnValue = configPath;
                }
                else {
                    throw new Error('--config requires a path argument');
                }
            }
        }
        return returnValue;
    }
    static async main() {
        const configPath = Daemon.configPathFromArgv(process.argv.slice(2));
        const configStore = new ConfigStore(configPath);
        await configStore.load();
        Shared.applyConfig(configStore);
        const dataDir = path.resolve(path.dirname(configPath), configStore.config.dataDir);
        await fs.mkdir(path.join(dataDir, 'library'), { recursive: true });
        const statePath = path.join(dataDir, 'state.json');
        const stateStore = new StateStore(statePath);
        const library = new Library(path.join(dataDir, 'library'));
        await stateStore.load();
        const llmQueue = new AsyncQueue();
        const buildSong = async (style, bKey, tKey, index) => {
            let returnValue;
            const filePath = library.pathFor(bKey, tKey, index, 'mp3');
            try {
                const audioData = await fs.readFile(filePath);
                const mp3 = new MP3Tag(audioData);
                mp3.read({ id3v1: false, id3v2: true });
                let readArtist = '';
                let readTitle = '';
                if (!mp3.error) {
                    if (mp3.tags.artist) {
                        readArtist = mp3.tags.artist;
                    }
                    if (mp3.tags.title) {
                        readTitle = mp3.tags.title;
                    }
                }
                returnValue = {
                    audio: audioData,
                    meta: {
                        prompt: style,
                        bandName: readArtist,
                        title: readTitle,
                        index: index,
                        bandKey: bKey,
                        themeKey: tKey,
                        position: 0
                    }
                };
            }
            catch (error) {
            }
            return returnValue;
        };
        const provider = createSongProvider({
            configStore,
            stateStore,
            generator: { kick: () => generator.kick() },
            buildSong
        });
        const broadcaster = new Broadcaster({
            provider,
            onListenersChange: () => generator.kick(),
            onSongStart: async (meta) => {
                await Promise.all([stateStore.setLastPlayedIndex(meta.bandKey, meta.themeKey, meta.index), stateStore.setCursor(meta.bandKey, meta.themeKey, meta.position), stateStore.incrementTotalPlays()]);
                generator.kick();
            }
        });
        const generator = new Generator({
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners: () => 0 < broadcaster.listeners,
            onSongReady: () => broadcaster.kick(),
            llm: () => Shared.instance.llm,
            llmQueue
        });
        const config = configStore.config;
        const streamListen = config.streamListen;
        const baseDeps = {
            configStore,
            stateStore,
            broadcaster,
            generator,
            fetchImpl: globalThis.fetch,
            llmQueue,
            llm: () => Shared.instance.llm,
            wwwDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'www')
        };
        const app = Routes.createApp({ ...baseDeps, includeStream: !streamListen });
        const handleShutdown = () => {
            console.log('Shutting down...');
            process.exit(0);
        };
        process.on('SIGINT', handleShutdown);
        process.on('SIGTERM', handleShutdown);
        serve({
            fetch: app.fetch,
            hostname: config.listen.host,
            port: config.listen.port
        });
        console.log(`aiCast listening at http://${config.listen.host}:${config.listen.port}/`);
        if (streamListen) {
            const streamApp = Routes.createStreamApp(baseDeps);
            serve({
                fetch: streamApp.fetch,
                hostname: streamListen.host,
                port: streamListen.port
            });
            console.log(`aiCast stream listening at http://${streamListen.host}:${streamListen.port}/stream`);
        }
        console.log(`Data directory: ${dataDir}`);
        console.log(`Bands: ${config.bands.length}, themes: ${config.themes.length}`);
    }
}
void Daemon.main().catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
});
//# sourceMappingURL=index.js.map