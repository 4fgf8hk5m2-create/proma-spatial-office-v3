import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const stagingRoot = path.join(projectRoot, 'staging');
const stagingUrlPrefix = '/__proma-staging__/';
const allowedStagingExtensions = new Set(['.glb', '.gltf', '.bin', '.json', '.ktx2', '.webp', '.png', '.jpg', '.jpeg']);
function installStagingAssetMiddleware(server) {
    server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
        if (!pathname.startsWith(stagingUrlPrefix))
            return next();
        const relativePath = decodeURIComponent(pathname.slice(stagingUrlPrefix.length));
        const filePath = path.resolve(stagingRoot, relativePath);
        const insideStaging = filePath === stagingRoot || filePath.startsWith(`${stagingRoot}${path.sep}`);
        if (!insideStaging || !allowedStagingExtensions.has(path.extname(filePath).toLowerCase())) {
            response.statusCode = 403;
            response.end('Preview asset path is not allowed');
            return;
        }
        if (!existsSync(filePath) || !statSync(filePath).isFile()) {
            response.statusCode = 404;
            response.end('Preview asset is not available yet');
            return;
        }
        const extension = path.extname(filePath).toLowerCase();
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('Content-Length', String(statSync(filePath).size));
        response.setHeader('Content-Type', extension === '.glb'
            ? 'model/gltf-binary'
            : extension === '.gltf' || extension === '.json'
                ? 'application/json; charset=utf-8'
                : 'application/octet-stream');
        createReadStream(filePath).pipe(response);
    });
}
function serveStagingPreviewAssets() {
    return {
        name: 'proma-staging-preview-assets',
        apply: 'serve',
        configureServer(server) {
            installStagingAssetMiddleware(server);
        },
        configurePreviewServer(server) {
            installStagingAssetMiddleware(server);
        },
    };
}
export default defineConfig({
    base: process.env.GITHUB_PAGES === '1' ? '/proma-spatial-office-v3/' : '/',
    plugins: [react(), serveStagingPreviewAssets()],
    server: {
        host: '127.0.0.1',
        port: 4173,
    },
    preview: {
        host: '127.0.0.1',
        port: 4174,
    },
});
