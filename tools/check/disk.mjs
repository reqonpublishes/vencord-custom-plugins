// A disk for the tests, in place of @api/DataStore.

/** One that can be slow or broken. Copies on the way in and out, the way the real one does */
export function fakeDisk(saved = {}) {
    const data = new Map(Object.entries(structuredClone(saved)));
    const disk = {
        data,
        failReads: 0,
        failWrites: 0,
        writes: 0,
        /** set to a promise to hold reads until it is done */
        gate: null,

        async get(key) {
            if (disk.gate) await disk.gate;
            if (disk.failReads > 0) {
                disk.failReads--;
                throw new Error("read failed");
            }
            return structuredClone(data.get(key));
        },
        getMany: keys => Promise.all(keys.map(key => disk.get(key))),
        async set(key, value) {
            if (disk.failWrites > 0) {
                disk.failWrites--;
                throw new Error("write failed");
            }
            disk.writes++;
            data.set(key, structuredClone(value));
        },
        async del(key) {
            data.delete(key);
        },
        async delMany(keys) {
            for (const key of keys) data.delete(key);
        },
        async update(key, change) {
            await disk.set(key, change(structuredClone(data.get(key))));
        }
    };
    return disk;
}

/** Something to wait for, and what lets it go */
export function gate() {
    let open;
    const promise = new Promise(resolve => open = resolve);
    return { promise, open };
}
