import { test, expect } from '@playwright/test';
import { MB, uid, start, makeFile, sha256, addFiles, item, expectUploaded, stored, events, recordUploads, received } from './helpers';

test('single-request upload stores the file and fires the events', async ({ page }, testInfo) => {
    const name = `single-${uid()}.bin`;
    const path = makeFile(testInfo, name, 200_000);
    await start(page);
    await addFiles(page, [path]);
    await expectUploaded(page, name);

    expect((await stored(page, name)).sha256).toBe(sha256(path));
    await expect.poll(async () => (await events(page)).map((e) => e.name).filter((n) => ['fileAdded', 'fileUploaded', 'filesUploaded'].includes(n)))
        .toEqual(['fileAdded', 'fileUploaded', 'filesUploaded']);
    // The hidden field sent with the form contains the uploaded file
    await expect(page.locator('input[type=hidden][name=files]')).toHaveAttribute('value', new RegExp(name));
});

test('chunked upload sends standard Content-Range headers with one upload_id', async ({ page }, testInfo) => {
    const name = `chunked-${uid()}.bin`;
    const size = 2.5 * MB;
    const path = makeFile(testInfo, name, size);
    const uploads = recordUploads(page);
    await start(page, { chunkSize: 1, chunkMinSize: 1 });
    await addFiles(page, [path]);
    await expectUploaded(page, name);

    expect(uploads.map((r) => r.headers()['content-range'])).toEqual([
        `bytes 0-1048575/${size}`,
        `bytes 1048576-2097151/${size}`,
        `bytes 2097152-${size - 1}/${size}`,
    ]);
    const ids = new Set((await received(page, name)).map((r) => r.fields.upload_id));
    expect(ids.size).toBe(1);
    expect([...ids][0]).toMatch(/^[a-z0-9]+$/);
    expect((await stored(page, name)).sha256).toBe(sha256(path));
});

test('lost response: the chunk is not stored twice (409 with offset)', async ({ page }, testInfo) => {
    const name = `lost-${uid()}.bin`;
    const path = makeFile(testInfo, name, 3 * MB);
    const statuses: number[] = [];
    page.on('response', (r) => r.request().method() === 'POST' && statuses.push(r.status()));
    await start(page, { uploadUrl: `/api/mock-upload?lose_at=${MB}`, chunkSize: 1, chunkMinSize: 1, retryDelays: [50] });
    await addFiles(page, [path]);
    await expectUploaded(page, name);

    expect(statuses).toContain(500);
    expect(statuses).toContain(409);
    expect((await stored(page, name)).sha256).toBe(sha256(path));
});

test('checksum is sent and a mismatch (460) is retried', async ({ page }, testInfo) => {
    const name = `checksum-${uid()}.bin`;
    const path = makeFile(testInfo, name, 2 * MB);
    await start(page, { uploadUrl: '/api/mock-upload?corrupt_at=0', checksum: true, chunkSize: 1, chunkMinSize: 1, retryDelays: [50] });
    await addFiles(page, [path]);
    await expectUploaded(page, name);

    const requests = await received(page, name);
    expect(requests.map((r) => r.status)).toEqual([460, 200, 200]);
    expect(requests[0].fields.checksum_algorithm).toBe('sha256');
    // The mock checks every checksum: a wrong one would have been answered with 460 again
    expect(requests[1].fields.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect((await stored(page, name)).sha256).toBe(sha256(path));
});

test('single-request uploads are retried, and the retry button works after the last attempt', async ({ page }, testInfo) => {
    const name = `retry-${uid()}.bin`;
    const path = makeFile(testInfo, name, 10_000);
    const uploads = recordUploads(page);
    await start(page, { uploadUrl: '/api/mock-upload?fail_first=2', retries: 1, retryDelays: [50] });
    await addFiles(page, [path]);

    const row = item(page, name);
    await expect(row).toHaveClass(/is-error/);
    await expect(row).toHaveClass(/is-retryable/);
    expect(uploads.length).toBe(2);
    expect((await events(page, 'uploadError'))[0].data.error).toMatchObject({ reason: 'http', status: 500 });

    await row.locator('.huply-file-item-actions-retry').click();
    await expectUploaded(page, name);
    expect(uploads.length).toBe(3);
});

test('server messages: 4xx shown, 5xx hidden', async ({ page }, testInfo) => {
    const rejected = `rejected-${uid()}.bin`;
    const failing = `failing-${uid()}.bin`;
    const paths = [makeFile(testInfo, rejected, 1000), makeFile(testInfo, failing, 1000)];
    await page.goto('/e2e/fixture.html');
    await page.waitForFunction(() => 'startHuply' in window);
    await page.evaluate(() => (window as any).startHuply({
        retries: 2,
        retryDelays: [50],
        beforeUpload: (fileItem: { name: string }, extras: { fields: Record<string, string> }) => {
            extras.fields.reject = fileItem.name.startsWith('rejected') ? '422' : '500';
        },
    }));
    await addFiles(page, paths);

    await expect(item(page, rejected)).toHaveClass(/is-error/);
    await expect(item(page, rejected).locator('.huply-file-item-subline')).toContainText('wurde vom Server abgelehnt');
    await expect(item(page, failing)).toHaveClass(/is-error/);
    await expect(item(page, failing).locator('.huply-file-item-subline')).not.toContainText('SQLSTATE');
    // 4xx is not retried automatically, 5xx is (retries: 2)
    expect((await received(page, rejected)).length).toBe(1);
    expect((await received(page, failing)).length).toBe(3);
});

test('file names are not interpreted as HTML', async ({ page }, testInfo) => {
    const name = `x<img src=x onerror=window.__xss=1>${uid()}.bin`;
    const path = makeFile(testInfo, name, 1000);
    for (const multiple of [true, false]) {
        await start(page, { multiple });
        await addFiles(page, [path]);
        await page.waitForTimeout(300);
        expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
        await expect(page.locator('.huply-wrapper img[src="x"]')).toHaveCount(0);
    }
});

test('maxConcurrentUploads limits parallel requests', async ({ page }, testInfo) => {
    const names = [1, 2, 3, 4].map((n) => `conc${n}-${uid()}.bin`);
    let active = 0, maxActive = 0;
    page.on('request', (r) => { if (r.method() === 'POST') { active++; maxActive = Math.max(maxActive, active); } });
    // "response" fires before huply sees the answer, so the next request can't overlap it
    page.on('response', (r) => r.request().method() === 'POST' && active--);
    page.on('requestfailed', (r) => r.method() === 'POST' && active--);
    await start(page, { uploadUrl: '/api/mock-upload?delay=200', maxConcurrentUploads: 2 });
    await addFiles(page, names.map((n) => makeFile(testInfo, n, 1000)));
    for (const n of names) await expectUploaded(page, n);
    expect(maxActive).toBe(2);
});

test('maxFiles: further files get an error and the dropzone is locked until a file is deleted', async ({ page }, testInfo) => {
    const names = [1, 2, 3].map((n) => `max${n}-${uid()}.bin`);
    await start(page, { maxFiles: 2 });
    await addFiles(page, names.map((n) => makeFile(testInfo, n, 1000)));

    await expectUploaded(page, names[0]);
    await expectUploaded(page, names[1]);
    await expect(item(page, names[2])).toHaveClass(/is-error/);
    const dropzone = page.locator('.huply-dropzone-lg');
    await expect(dropzone).toHaveClass(/is-disabled/);
    await expect(dropzone).toHaveAttribute('aria-disabled', 'true');
    await expect(dropzone).toContainText('Maximum of 2 files reached');

    await item(page, names[0]).locator('.huply-file-item-actions-delete').click();
    await expect(dropzone).not.toHaveClass(/is-disabled/);
});

test('invalid file types are rejected before the upload', async ({ page }, testInfo) => {
    const name = `bad-${uid()}.exe`;
    const uploads = recordUploads(page);
    await start(page);
    await addFiles(page, [makeFile(testInfo, name, 1000)]);
    await expect(item(page, name)).toHaveClass(/is-error/);
    expect(uploads.length).toBe(0);
    expect((await events(page, 'uploadError'))[0].data.error.reason).toBe('validation');
});
