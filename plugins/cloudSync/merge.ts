/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Putting together what two devices each changed.
 *
 * Two lists alone cannot say whether something in only one of them was added there or taken
 * off the other. So each device remembers how things stood when it last synced, and both
 * lists are compared with that: what only one side changed is taken from that side, and where
 * both changed the same thing this device's is kept. Something taken off on one side and
 * changed on the other stays, since losing it is the worse mistake.
 *
 * The phone has this same file. The two have to agree, so a change here is a change there.
 */

type Fields = Record<string, any>;

const isRecord = (value: any): value is Fields => !!value && typeof value === "object" && !Array.isArray(value);

/** A value as text, with keys in one order, so the same things always compare as the same */
function textOf(value: any): string {
    if (Array.isArray(value)) return "[" + value.map(textOf).join() + "]";
    if (!isRecord(value)) return JSON.stringify(value) ?? "null";

    return "{" + Object.keys(value).filter(key => value[key] !== undefined).sort()
        .map(key => JSON.stringify(key) + ":" + textOf(value[key])).join() + "}";
}

export const same = (a: any, b: any) => textOf(a) === textOf(b);

/** Something with no parts: whichever side changed it, and this one's when both did */
const pick = (base: any, ours: any, theirs: any) => same(ours, base) ? theirs : ours;

/** Every key in any of them. Built through entries so that no key can be mistaken for a prototype */
const keysOf = (...all: (Fields | undefined)[]) => [...new Set(all.flatMap(one => Object.keys(one ?? {})))];
const own = (from: Fields | undefined, key: string) => from && Object.prototype.hasOwnProperty.call(from, key) ? from[key] : undefined;

/** One thing on a list. `undefined` is not being on it */
function mergeThing(base: any, ours: any, theirs: any): any {
    if (same(ours, theirs)) return ours;
    if (same(ours, base)) return theirs === undefined || !isRecord(theirs) || !isRecord(ours) ? theirs : { ...ours, ...theirs };
    if (same(theirs, base)) return ours === undefined || !isRecord(theirs) || !isRecord(ours) ? ours : { ...theirs, ...ours };

    // changed on both sides, and taken off altogether on one of them
    if (ours === undefined) return theirs;
    if (theirs === undefined) return ours;
    if (!isRecord(ours) || !isRecord(theirs)) return ours;

    // Parts one side does not have are kept: they are often ones that device does not know about
    const was = isRecord(base) ? base : {};
    return Object.fromEntries(keysOf(theirs, ours).map(key => {
        const [a, b] = [own(ours, key), own(theirs, key)];
        return [key, a === undefined ? b : b === undefined ? a : pick(own(was, key), a, b)];
    }));
}

/**
 * A list. Ids, words and stretches are each there or not, and things with an id are told
 * apart by it. Anything else, such as the two ends of a time frame, only makes sense whole.
 */
function mergeList(base: any[], ours: any[], theirs: any[]): any[] {
    const all = [...base, ...ours, ...theirs];
    const byId = all.every(one => isRecord(one) && typeof one.id === "string");
    if (!byId && !all.every(one => typeof one === "string") && !all.every(Array.isArray)) return pick(base, ours, theirs);

    const index = (list: any[]) => new Map(list.map(one => [byId ? one.id : textOf(one), one]));
    const [was, mine, other] = [base, ours, theirs].map(index);

    const merged = [...new Set([...other.keys(), ...mine.keys()])]
        .map(key => mergeThing(was.get(key), mine.get(key), other.get(key)))
        .filter(one => one !== undefined);

    // Ids here are Discord's, which count up with time: shorter is older, then the digits decide
    return byId ? merged.sort((a, b) => a.id.length - b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) : merged;
}

const listOrNone = (value: any) => value === undefined || Array.isArray(value);

function mergeValue(base: any, ours: any, theirs: any): any {
    // A list with nothing left on it may be left out altogether, so missing is empty here
    if ((Array.isArray(ours) || Array.isArray(theirs)) && [base, ours, theirs].every(listOrNone)) {
        const merged = mergeList(base ?? [], ours ?? [], theirs ?? []);
        return merged.length || (ours && theirs) ? merged : undefined;
    }

    return mergeThing(base, ours, theirs);
}

function mergeField(base: any, ours: any, theirs: any): any {
    if (!isRecord(ours) || !isRecord(theirs)) return mergeValue(base, ours, theirs);

    const was = isRecord(base) ? base : {};
    return Object.fromEntries(keysOf(theirs, ours)
        .map(key => [key, mergeValue(own(was, key), own(ours, key), own(theirs, key))])
        .filter(([, value]) => value !== undefined));
}

/** How many things are in the lists of a plugin's data. Plain numbers are not a list */
function sizeOf(fields: Fields, names: string[]): number {
    let n = 0;
    for (const name of names) {
        const field = own(fields, name);
        if (Array.isArray(field)) n += field.length;
        else if (isRecord(field)) for (const value of Object.values(field)) n += Array.isArray(value) ? value.length : 1;
    }
    return n;
}

/** More than this gone at once, with nothing left, is taken for a reset. Fewer is just the last few being undone */
const A_FEW = 3;

/**
 * One plugin's data from both sides, given how it stood at the last sync.
 *
 * A whole field missing from one side is one that side does not keep, not one it emptied.
 *
 * Without a last sync, nothing can be told to have been removed, so everything is kept. The
 * same goes when one side suddenly has nothing at all: that is far more often a reset or a
 * reinstall than somebody clearing everything, and Upload and Download are there for that.
 */
export function merge(base: Fields | null | undefined, ours: Fields, theirs: Fields): Fields {
    const names = Object.keys(base ?? {});
    const reset = !!base && sizeOf(base, names) > A_FEW && (!sizeOf(ours, names) || !sizeOf(theirs, names));
    const was = base && !reset ? base : {};

    return Object.fromEntries(keysOf(theirs, ours).map(name => {
        const [a, b] = [own(ours, name), own(theirs, name)];
        // null is a number that has not been set, so without a last sync the one that has wins
        if (a === undefined || (a === null && own(was, name) === undefined && b !== undefined)) return [name, b];
        if (b === undefined) return [name, a];
        return [name, mergeField(own(was, name), a, b)];
    }));
}

const FAKES = ["friended", "incoming", "pending", "blocked"];

/**
 * A person is only ever one fake at a time. Made one thing here and another there, they would
 * come out as both, so this device's is kept.
 */
export function oneFakeEach(merged: Fields, ours: Fields): Fields {
    const out = { ...merged };
    const lists = FAKES.filter(name => isRecord(out[name]));

    for (const id of new Set(lists.flatMap(name => Object.keys(out[name])))) {
        const on = lists.filter(name => own(out[name], id) !== undefined);
        if (on.length < 2) continue;

        const keep = on.find(name => own(ours[name], id) !== undefined) ?? on[0];
        for (const name of on) {
            if (name !== keep) out[name] = Object.fromEntries(Object.entries(out[name]).filter(([key]) => key !== id));
        }
    }

    return out;
}
