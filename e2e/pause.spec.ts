import { test, expect } from '@playwright/test';
import { MB, uid, start, makeFile, sha256, addFiles, item, expectUploaded, stored, events, recordUploads, received } from './helpers';

const chunked = { chunkSize: 1, chunkMinSize: 1, resumable: true, retryDelays: [50] };

test('pause stops requests, resume continues at the stored offset', async ({ page }, testInfo) => {
    const name = `pause-${uid()}.bin`;
    const path = makeFile(testInfo, name, 4 * MB);
    const uploads = recordUploads(page);
    await start(page, { ...chunked, uploadUrl: '/api/mock-upload?delay=250' });
    await addFiles(page, [path]);

    const row = item(page, name);
    await expect(row).toHaveClass(/is-pausable/);
    await row.locator('.huply-file-item-actions-pause').click();
    await expect(row).toHaveClass(/is-paused/);
    await page.waitForTimeout(400);
    const countWhilePaused = uploads.length;
    await page.waitForTimeout(800);
    expect(uploads.length).toBe(countWhilePaused);
    expect((await events(page, 'uploadPaused')).length).toBe(1);

    await row.locator('.huply-file-item-actions-resume').click();
    await expectUploaded(page, name);
    expect((await events(page, 'uploadResumed')).length).toBe(1);
    expect((await stored(page, name)).sha256).toBe(sha256(path));
});

for (const withStatusUrl of [true, false]) test(`an upload continues after a page reload (${withStatusUrl ? 'with' : 'without'} statusUrl)`, async ({ page }, testInfo) => {
    const name = `reload-${uid()}.bin`;
    const path = makeFile(testInfo, name, 4 * MB);
    const options = { ...chunked, uploadUrl: '/api/mock-upload?delay=250', ...(withStatusUrl ? { statusUrl: '/api/mock-upload/status/{{uploadId}}' } : {}) };
    await start(page, options);
    await addFiles(page, [path]);
    const row = item(page, name);
    await expect(row).toHaveClass(/is-pausable/);
    await row.locator('.huply-file-item-actions-pause').click();
    await expect(row).toHaveClass(/is-paused/);

    const uploadsAfterReload = recordUploads(page);
    const statusRequests: string[] = [];
    page.on('request', (r) => r.url().includes('/status/') && statusRequests.push(r.url()));
    await page.reload();
    await page.waitForFunction(() => 'startHuply' in window);
    await page.evaluate((o) => (window as any).startHuply(o), options);
    await addFiles(page, [path]);
    await expectUploaded(page, name);

    const ids = new Set((await received(page, name)).map((r) => r.fields.upload_id));
    expect(ids.size).toBe(1);
    if (withStatusUrl) {
        expect(statusRequests.length).toBe(1);
        expect(statusRequests[0]).toContain([...ids][0]);
        expect(uploadsAfterReload[0].headers()['content-range']).not.toMatch(/^bytes 0-/);
    } else {
        // Without statusUrl the first chunk is sent again and the backend answers 409 with its offset
        expect(uploadsAfterReload[0].headers()['content-range']).toMatch(/^bytes 0-/);
        expect((await received(page, name)).map((r) => r.status)).toContain(409);
    }
    expect((await stored(page, name)).sha256).toBe(sha256(path));
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('huply-upload:')).length)).toBe(0);
});

test('pause and resume in the gallery view', async ({ page }, testInfo) => {
    const name = `gallery-${uid()}.bin`;
    const path = makeFile(testInfo, name, 3 * MB);
    await start(page, { ...chunked, fileListTheme: 'gallery', uploadUrl: '/api/mock-upload?delay=250' });
    await addFiles(page, [path]);
    const row = page.locator('.is-gallery .huply-file-item').first();
    await expect(row).toHaveClass(/is-pausable/);
    await row.hover();
    await row.locator('.huply-file-item-actions-pause').click();
    await expect(row).toHaveClass(/is-paused/);
    await row.hover();
    await row.locator('.huply-file-item-actions-resume').click();
    await expect(row).toHaveClass(/is-uploaded/, { timeout: 20_000 });
    expect((await stored(page, name)).sha256).toBe(sha256(path));
});

test('deleting a file during the upload aborts it', async ({ page }, testInfo) => {
    const name = `delete-${uid()}.bin`;
    const uploads = recordUploads(page);
    await start(page, { ...chunked, uploadUrl: '/api/mock-upload?delay=250' });
    await addFiles(page, [makeFile(testInfo, name, 4 * MB)]);
    const row = item(page, name);
    await expect(row).toHaveClass(/is-uploading/);
    await row.locator('.huply-file-item-actions-delete').click();
    await expect(row).toHaveCount(0);
    const count = uploads.length;
    await page.waitForTimeout(800);
    expect(uploads.length).toBe(count);
    expect((await events(page, 'fileDeleted')).length).toBe(1);
});

test('chunked uploads to a backend without offset check cannot be paused', async ({ page }, testInfo) => {
    const name = `legacy-${uid()}.bin`;
    await start(page, { ...chunked, uploadUrl: '/api/mock-upload?delay=200&legacy=1' });
    await addFiles(page, [makeFile(testInfo, name, 3 * MB)]);
    const row = item(page, name);
    await expect(row).toHaveClass(/is-uploading/);
    await page.waitForTimeout(700);
    await expect(row).not.toHaveClass(/is-pausable/);
    await expectUploaded(page, name);
});

test('single-request uploads can be paused and start over', async ({ page }, testInfo) => {
    const name = `singlepause-${uid()}.bin`;
    const uploads = recordUploads(page);
    await start(page, { resumable: true, uploadUrl: '/api/mock-upload?delay=500' });
    await addFiles(page, [makeFile(testInfo, name, 1000)]);
    const row = item(page, name);
    await expect(row).toHaveClass(/is-pausable/);
    await row.locator('.huply-file-item-actions-pause').click();
    await expect(row).toHaveClass(/is-paused/);
    await row.locator('.huply-file-item-actions-resume').click();
    await expectUploaded(page, name);
    expect(uploads.length).toBe(2);
    // Note: the aborted first request may still have been stored by the backend
});

test('uploads pause while offline and continue when back online', async ({ page, context }, testInfo) => {
    const name = `offline-${uid()}.bin`;
    const path = makeFile(testInfo, name, 4 * MB);
    await start(page, { ...chunked, uploadUrl: '/api/mock-upload?delay=250' });
    await addFiles(page, [path]);
    const row = item(page, name);
    await expect(row).toHaveClass(/is-pausable/);

    await context.setOffline(true);
    await expect(row).toHaveClass(/is-paused/);
    await expect(row.locator('.huply-file-item-subline')).toContainText('Offline');
    await page.waitForTimeout(500);
    await context.setOffline(false);
    await expectUploaded(page, name);
    expect((await stored(page, name)).sha256).toBe(sha256(path));
});

for (const warnOnLeave of [true, false]) {
    test(`leaving the page during an upload ${warnOnLeave ? 'asks' : 'does not ask'} for confirmation (warnOnLeave: ${warnOnLeave})`, async ({ page }, testInfo) => {
        const name = `leave-${uid()}.bin`;
        await start(page, { warnOnLeave, uploadUrl: '/api/mock-upload?delay=3000' });
        // Browsers only show the dialog after a user interaction
        await page.locator('#text-field').click();
        await addFiles(page, [makeFile(testInfo, name, 1000)]);
        await expect(item(page, name)).toHaveClass(/is-uploading/);

        let dialogType: string | undefined;
        page.on('dialog', async (dialog) => { dialogType = dialog.type(); await dialog.accept(); });
        await page.close({ runBeforeUnload: true });
        await page.waitForEvent('close');
        expect(dialogType).toBe(warnOnLeave ? 'beforeunload' : undefined);
    });
}
