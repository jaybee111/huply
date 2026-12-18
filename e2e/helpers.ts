import { expect, Page, TestInfo, Request } from '@playwright/test';
import { createHash } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';

export const MB = 1024 * 1024;

/** Unique file names: the mock backend is shared by all tests */
export const uid = () => Math.random().toString(36).slice(2, 8);

/** Opens the test page and starts huply with JSON options (functions: call window.startHuply yourself) */
export async function start(page: Page, options: Record<string, unknown> = {}, attributes: Record<string, string> = {}) {
    await page.goto('/e2e/fixture.html');
    await page.waitForFunction(() => 'startHuply' in window);
    await page.evaluate(([o, a]) => (window as any).startHuply(o, a), [options, attributes] as const);
}

/** Writes a file with deterministic, non-repeating content and returns its path */
export function makeFile(testInfo: TestInfo, name: string, size: number): string {
    const data = Buffer.alloc(size);
    for (let i = 0; i < size; i++) {
        data[i] = (i * 31 + (i >> 8) * 7) & 0xff;
    }
    const path = testInfo.outputPath(name);
    writeFileSync(path, data);
    return path;
}

export const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

export async function addFiles(page: Page, paths: string[]) {
    await page.locator('.huply-input').setInputFiles(paths);
}

/** File row by name. Matches without the extension, so a name renamed by the backend (name-abc123.bin) is found too. */
export function item(page: Page, name: string) {
    const stem = name.replace(/\.[^.]+$/, '');
    return page.locator('.huply-file-item').filter({ has: page.locator('.huply-file-item-headline', { hasText: stem }) });
}

export async function expectUploaded(page: Page, name: string, timeout = 20_000) {
    await expect(item(page, name)).toHaveClass(/is-uploaded/, { timeout });
}

/** What the mock backend stored for this file name */
export async function stored(page: Page, name: string) {
    const response = await page.request.get('/api/mock-upload/__debug/files/' + encodeURIComponent(name));
    expect(response.ok(), `file ${name} stored by the backend`).toBeTruthy();
    return response.json() as Promise<{ size: number, sha256: string, fields: Record<string, string>, headers: Record<string, string>, base64?: string }>;
}

export async function events(page: Page, name?: string): Promise<Array<{ name: string, data: any }>> {
    const all = await page.evaluate(() => (window as any).huplyEvents);
    return name ? all.filter((e: { name: string }) => e.name === name) : all;
}

/** Collects the upload POST requests of the page */
export function recordUploads(page: Page) {
    const requests: Request[] = [];
    page.on('request', (request) => {
        if (request.method() === 'POST' && request.url().includes('/api/mock-upload')) {
            requests.push(request);
        }
    });
    return requests;
}

/** Upload requests the mock backend received for this (original) file name */
export async function received(page: Page, name: string) {
    const response = await page.request.get('/api/mock-upload/__debug/requests/' + encodeURIComponent(name));
    return response.json() as Promise<Array<{ contentRange: string | null, fields: Record<string, string>, status: number }>>;
}
