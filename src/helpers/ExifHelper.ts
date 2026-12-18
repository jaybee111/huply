/**
 * Removes location data from JPEG files without re-encoding them (option "removeGpsData"):
 * - EXIF: the GPS block is emptied (entries and their values are overwritten with zeros),
 * - XMP: a block containing GPS data is removed.
 * The image data is not touched. The result is the same for the same input, so an upload can still be
 * resumed after a reload (option "resumable").
 */

// Metadata segments are at the start of a JPEG: only this part is read and changed
const HEAD_READ_BYTES = 1024 * 1024;

const TYPE_SIZES: Record<number, number> = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8};

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
const XMP_HEADER = 'http://ns.adobe.com/xap/1.0/\0';

function startsWith(bytes: Uint8Array, offset: number, expected: number[]): boolean {
    return expected.every((value, index) => bytes[offset + index] === value);
}

/**
 * Empties the GPS IFD of an EXIF segment in place. Returns true if something was removed.
 */
function wipeExifGps(bytes: Uint8Array, tiffStart: number, tiffEnd: number): boolean {
    if(tiffEnd - tiffStart < 8) {
        return false;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    const order = view.getUint16(tiffStart);
    if(order !== 0x4949 && order !== 0x4d4d) {
        return false;
    }
    const little = order === 0x4949;
    const u16 = (pos: number) => view.getUint16(pos, little);
    const u32 = (pos: number) => view.getUint32(pos, little);
    const inside = (pos: number, length: number) => pos >= tiffStart && pos + length <= tiffEnd;

    const ifd0 = tiffStart + u32(tiffStart + 4);
    if(!inside(ifd0, 2)) {
        return false;
    }
    const ifd0Count = u16(ifd0);
    let gpsIfd = -1;
    for(let i = 0; i < ifd0Count; i++) {
        const entry = ifd0 + 2 + i * 12;
        if(!inside(entry, 12)) {
            return false;
        }
        if(u16(entry) === 0x8825) {
            gpsIfd = tiffStart + u32(entry + 8);
        }
    }
    if(gpsIfd < 0 || !inside(gpsIfd, 2)) {
        return false;
    }

    const gpsCount = u16(gpsIfd);
    if(!inside(gpsIfd + 2, gpsCount * 12)) {
        return false;
    }
    for(let i = 0; i < gpsCount; i++) {
        const entry = gpsIfd + 2 + i * 12;
        const size = (TYPE_SIZES[u16(entry + 2)] ?? 1) * u32(entry + 4);
        // Values of more than 4 bytes are stored elsewhere: overwrite them too
        if(size > 4) {
            const valueStart = tiffStart + u32(entry + 8);
            if(inside(valueStart, size)) {
                bytes.fill(0, valueStart, valueStart + size);
            }
        }
    }
    // No entries left; the following "next IFD" pointer (now zero) ends the chain
    bytes.fill(0, gpsIfd, gpsIfd + 2 + gpsCount * 12 + (inside(gpsIfd + 2 + gpsCount * 12, 4) ? 4 : 0));
    return gpsCount > 0;
}

async function removeGpsData(file: File): Promise<File> {
    const isJpeg = /\.(jpe?g|jfif)$/i.test(file.name) || file.type === 'image/jpeg';
    if(!isJpeg) {
        return file;
    }

    const head = new Uint8Array(await file.slice(0, HEAD_READ_BYTES).arrayBuffer());
    if(head[0] !== 0xff || head[1] !== 0xd8) {
        return file;
    }

    let changed = false;
    const parts: Uint8Array<ArrayBuffer>[] = [head.subarray(0, 2)];
    let pos = 2;
    let end = 2;

    // Walk the segments until the image data starts (SOS)
    while(pos + 4 <= head.length && head[pos] === 0xff) {
        const marker = head[pos + 1];
        if(marker === 0xda || marker === 0xd9) {
            break;
        }
        const length = (head[pos + 2] << 8) | head[pos + 3];
        const segmentEnd = pos + 2 + length;
        if(length < 2 || segmentEnd > head.length) {
            // Unexpected structure: don't upload a file that might still contain its location
            throw new Error('JPEG metadata could not be read');
        }

        let keep = true;
        if(marker === 0xe1) {
            const dataStart = pos + 4;
            if(startsWith(head, dataStart, EXIF_HEADER)) {
                changed = wipeExifGps(head, dataStart + 6, segmentEnd) || changed;
            } else {
                const header = new TextDecoder('latin1').decode(head.subarray(dataStart, Math.min(dataStart + XMP_HEADER.length, segmentEnd)));
                if(header === XMP_HEADER) {
                    const xmp = new TextDecoder('latin1').decode(head.subarray(dataStart, segmentEnd));
                    if(/exif:GPS|GPSLatitude|GPSLongitude/.test(xmp)) {
                        keep = false;
                        changed = true;
                    }
                }
            }
        }
        if(keep) {
            parts.push(head.subarray(pos, segmentEnd));
        }
        pos = segmentEnd;
        end = segmentEnd;
    }

    if(!changed) {
        return file;
    }

    // Changed metadata segments + the rest of the file unchanged. Same name and date, so the result
    // is identical for the same input (resumable uploads).
    return new File([...parts, file.slice(end)], file.name, {type: file.type, lastModified: file.lastModified});
}

export {removeGpsData};
