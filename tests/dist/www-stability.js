import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
const buildCommand = 'pnpm';
const buildArguments = ['build:frontend'];
const indexHtmlPath = path.resolve('www', 'index.html');
function contentHash(bytes) {
    return createHash('shake256', { outputLength: 12 }).update(bytes).digest('base64url');
}
function runBuild() {
    return new Promise((resolve, reject) => {
        const childProcess = spawn(buildCommand, buildArguments, { stdio: 'inherit' });
        childProcess.on('error', (error) => {
            reject(new Error(`failed to start ${buildCommand} ${buildArguments.join(' ')}: ${error.message}`));
        });
        childProcess.on('close', (code, signal) => {
            if (0 === code) {
                resolve();
            }
            else {
                const signalDescription = signal ? ` (signal ${signal})` : '';
                reject(new Error(`${buildCommand} ${buildArguments.join(' ')} exited with code ${code}${signalDescription}`));
            }
        });
    });
}
async function main() {
    await runBuild();
    const firstBytes = await fs.readFile(indexHtmlPath);
    await runBuild();
    const secondBytes = await fs.readFile(indexHtmlPath);
    const firstDigest = contentHash(firstBytes);
    const secondDigest = contentHash(secondBytes);
    if (!firstBytes.equals(secondBytes)) {
        throw new Error(`www/index.html is not byte-identical across two sequential frontend builds: ` +
            `first build produced ${firstBytes.length} bytes (shake256-96 ${firstDigest}), ` +
            `second build produced ${secondBytes.length} bytes (shake256-96 ${secondDigest})`);
    }
    console.log(`www/index.html is byte-identical across two sequential frontend builds (${firstBytes.length} bytes, shake256-96 ${firstDigest})`);
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
//# sourceMappingURL=www-stability.js.map