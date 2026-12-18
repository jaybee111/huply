/**
 * Checks that every entry point in package.json exists in the build and can be loaded
 * with require() and import (run after npm run build).
 */
import { readFileSync, existsSync } from 'fs';
import { createRequire } from 'module';
import { resolve } from 'path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const paths = new Set([pkg.main, pkg.module]);
const collect = (value) => typeof value === 'string' ? paths.add(value) : Object.values(value ?? {}).forEach(collect);
collect(pkg.exports);

let failed = false;
for (const path of paths) {
    if (!existsSync(path)) {
        console.error(`✖ ${path} does not exist (run npm run build)`);
        failed = true;
    }
}

const check = async (label, load) => {
    try {
        const mod = await load();
        const Huply = mod.default ?? mod;
        if (typeof Huply !== 'function') throw new Error('default export is not the Huply class');
        console.log(`✔ ${label}`);
    } catch (error) {
        console.error(`✖ ${label}: ${error.message}`);
        failed = true;
    }
};
if (!failed) {
    await check(`require('huply') → ${pkg.exports['.'].require}`, () => createRequire(import.meta.url)(resolve(pkg.exports['.'].require)));
    await check(`import 'huply' → ${pkg.exports['.'].import}`, () => import(resolve(pkg.exports['.'].import)));
}
process.exit(failed ? 1 : 0);
