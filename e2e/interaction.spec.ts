import { test, expect, Page } from '@playwright/test';
import { readFileSync, writeFileSync, copyFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { MB, uid, start, makeFile, addFiles, item, expectUploaded, stored, events, recordUploads } from './helpers';

/** Dispatches a drop or paste event with files created in the page */
async function dispatchFiles(page: Page, type: 'drop' | 'paste', selector: string, names: string[]) {
    await page.evaluate(([type, selector, names]) => {
        const dataTransfer = new DataTransfer();
        (names as string[]).forEach((name) => dataTransfer.items.add(new File(['content of ' + name], name, { type: name.endsWith('.png') ? 'image/png' : 'text/plain' })));
        const target = document.querySelector(selector as string)!;
        const event = type === 'drop'
            ? new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true })
            : new ClipboardEvent('paste', { clipboardData: dataTransfer, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
    }, [type, selector, names] as const);
}

test('dropping files adds them', async ({ page }) => {
    const names = [`drop1-${uid()}.txt`, `drop2-${uid()}.txt`];
    await start(page);
    await dispatchFiles(page, 'drop', '.huply-dropzone-lg', names);
    for (const name of names) await expectUploaded(page, name);
});

test('single mode only uses the first dropped file (small theme)', async ({ page }) => {
    const names = [`first-${uid()}.txt`, `second-${uid()}.txt`];
    await start(page, { multiple: false, dropzoneTheme: 'sm' });
    await expect(page.locator('.huply-dropzone-sm')).toBeVisible();
    await dispatchFiles(page, 'drop', '.huply-dropzone-sm', names);
    await expect.poll(async () => (await events(page, 'fileUploaded')).length).toBe(1);
    expect((await events(page, 'fileAdded')).map((e) => e.data.name)).toEqual([names[0]]);
});

test('paste into the dropzone (default) renames clipboard images', async ({ page }) => {
    await start(page);
    await dispatchFiles(page, 'paste', '.huply-dropzone-lg', ['image.png']);
    await expect.poll(async () => (await events(page, 'fileAdded')).map((e) => e.data.name)).toEqual([expect.stringMatching(/^paste-\d{8}-\d{6}\.png$/)]);
});

test('paste: "document" accepts files anywhere except in text fields', async ({ page }) => {
    const name = `doc-${uid()}.txt`;
    await start(page, { paste: 'document' });
    await dispatchFiles(page, 'paste', '#text-field', [`ignored-${uid()}.txt`]);
    await dispatchFiles(page, 'paste', 'body', [name]);
    await expectUploaded(page, name);
    expect((await events(page, 'fileAdded')).length).toBe(1);
});

test('the dropzone opens the file dialog with the keyboard', async ({ page }) => {
    await start(page);
    const dropzone = page.locator('.huply-dropzone-lg');
    await expect(dropzone).toHaveAttribute('role', 'button');
    await dropzone.focus();
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    expect(await chooser).toBeTruthy();
});

test('speed, remaining time and total progress are shown', async ({ page }, testInfo) => {
    const name = `stats-${uid()}.bin`;
    const second = `stats2-${uid()}.bin`;
    await start(page, { chunkSize: 1, chunkMinSize: 1, uploadUrl: '/api/mock-upload?delay=300' });
    // The total progress is shown from two files on
    await addFiles(page, [makeFile(testInfo, name, 4 * MB), makeFile(testInfo, second, 1000)]);
    await expect(item(page, name).locator('.huply-file-item-subline')).toContainText('/s');
    await expect(page.locator('.huply-total-progress')).toBeVisible();
    await expectUploaded(page, name);
    await expect.poll(async () => (await events(page, 'totalProgress')).some((e) => e.data.complete)).toBe(true);
});

test('hooks: beforeUpload adds fields and headers, transformFile changes the content', async ({ page }, testInfo) => {
    const name = `hook-${uid()}.txt`;
    await page.goto('/e2e/fixture.html');
    await page.waitForFunction(() => 'startHuply' in window);
    await page.evaluate(() => (window as any).startHuply({
        beforeUpload: async (_fileItem: unknown, extras: { fields: Record<string, string>, headers: Record<string, string> }) => {
            extras.fields.album = 'holiday';
            extras.headers['X-Test'] = 'yes';
        },
        transformFile: async (file: File) => new File([(await file.text()).toUpperCase()], file.name, { type: file.type }),
    }));
    const path = testInfo.outputPath(name);
    writeFileSync(path, 'hello world');
    await addFiles(page, [path]);
    await expectUploaded(page, name);
    const file = await stored(page, name);
    expect(Buffer.from(file.base64!, 'base64').toString()).toBe('HELLO WORLD');
    expect(file.fields.album).toBe('holiday');
    expect(file.headers['x-test']).toBe('yes');
});

test('removeGpsData removes the location without changing the image data', async ({ page }, testInfo) => {
    const source = fileURLToPath(new URL('./fixtures/with-gps.jpg', import.meta.url));
    const name = `gps-${uid()}.jpg`;
    const path = testInfo.outputPath(name);
    copyFileSync(source, path);
    await start(page, { removeGpsData: true });
    await addFiles(page, [path]);
    await expectUploaded(page, name);

    const input = readFileSync(path);
    const output = Buffer.from((await stored(page, name)).base64!, 'base64');
    expect(input.includes('GPSLatitude')).toBe(true);
    expect(output.includes('GPSLatitude')).toBe(false);
    expect(output.length).toBeLessThan(input.length);
    const sos = (data: Buffer) => data.subarray(data.indexOf(Buffer.from([0xff, 0xda])));
    expect(sos(output).equals(sos(input))).toBe(true);
});

test('destroy() aborts uploads, stops requests and restores the input', async ({ page }, testInfo) => {
    const name = `destroy-${uid()}.bin`;
    const uploads = recordUploads(page);
    await start(page, { chunkSize: 1, chunkMinSize: 1, uploadUrl: '/api/mock-upload?delay=300' });
    await addFiles(page, [makeFile(testInfo, name, 4 * MB)]);
    await expect(item(page, name)).toHaveClass(/is-uploading/);
    await page.evaluate(() => (window as any).huply.destroy());
    const count = uploads.length;
    await page.waitForTimeout(1000);
    expect(uploads.length).toBe(count);
    await expect(page.locator('.huply-wrapper')).toHaveCount(0);
    await expect(page.locator('#app > input[type=file][name=files]')).toHaveCount(1);
});
