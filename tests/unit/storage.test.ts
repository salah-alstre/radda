import { describe, expect, it } from 'vitest';
import { bytesIn, packBlobs, restoreBackup, unpackBlobs } from '../../src/lib/storage';

describe('blob packing for IndexedDB', () => {
  it('round-trips nested blobs and leaves other values alone', async () => {
    const v = { a: new Blob(['hello'], { type: 'text/plain' }), list: [{ blob: new Blob([new Uint8Array([1, 2, 3])]) }], n: 3, s: 'x', nil: null, arr: new Float32Array([1]) };
    const packed = await packBlobs(v);
    expect(packed.a).not.toBeInstanceOf(Blob);
    expect(packed.n).toBe(3);
    expect(packed.arr).toBeInstanceOf(Float32Array);
    const back = unpackBlobs(packed);
    expect(back.a).toBeInstanceOf(Blob);
    expect(back.a.type).toBe('text/plain');
    expect(await back.a.text()).toBe('hello');
    expect([...new Uint8Array(await back.list[0].blob.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(back.nil).toBeNull();
  });
  it('reads old records that still hold real Blobs', () => {
    const b = new Blob(['old']);
    expect(unpackBlobs({ source: b }).source).toBe(b);
  });
});

describe('library helpers', () => {
  it('counts the stored bytes of a project record', async () => {
    const rec = { source: new Blob([new Uint8Array(1000)]), thumb: await packBlobs(new Blob([new Uint8Array(200)])), edit: { fonts: [{ data: new Blob([new Uint8Array(50)]) }] }, name: 'x' };
    expect(bytesIn(rec)).toBe(1250);
  });
  it('refuses files that are not Radda backups before touching storage', async () => {
    await expect(restoreBackup(new Blob(['PNG....not a backup']))).rejects.toMatchObject({ code: 'backup-invalid' });
    const head = new Uint8Array(12);
    head.set([82, 68, 66, 75]); // RDBK
    new DataView(head.buffer).setUint32(4, 99, true); // a future format version
    await expect(restoreBackup(new Blob([head]))).rejects.toMatchObject({ code: 'backup-invalid' });
  });
});
