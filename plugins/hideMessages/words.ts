/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { timeOf } from "../_shared/snowflake";
import { dayAndTime } from "../_shared/time";

/**
 * Finding messages by a word in them.
 *
 * A word counts anywhere in the text and in any case, the same as on the phone: "baby" also finds
 * "Baby" and "babyyy". Nothing is kept here.
 */

/** When a word hides messages, as two moments in ms. Null leaves that end open */
export type Span = [from: number | null, to: number | null];

export interface Rule {
    word: string;
    /** Only messages sent in between. Without it, any of them */
    span?: Span;
}

/** When a word hides messages, in words. Nothing for one that does at any time */
export function spanText([from, to]: Span = [null, null]): string {
    if (from !== null && to !== null) return `${dayAndTime(from)} – ${dayAndTime(to)}`;
    if (from !== null) return `From ${dayAndTime(from)}`;
    return to !== null ? `Until ${dayAndTime(to)}` : "";
}

/** A word as it is kept: lower case, with single spaces */
export const cleanWord = (word: string) => word.replace(/\s+/g, " ").trim().toLowerCase();

/** A list of them as it is kept: none empty, and each only once */
export function cleanRules(rules: Rule[]): Rule[] {
    const all = new Map<string, Rule>();

    for (const { word, span } of rules) {
        const clean = cleanWord(word);
        if (clean) all.set(clean, span && (span[0] !== null || span[1] !== null) ? { word: clean, span } : { word: clean });
    }

    return [...all.values()];
}

const lists = (...all: unknown[]): any[] => all.flatMap(one => Array.isArray(one) ? one : []);

/** Buttons, menus and blocks of text, and those inside of them */
const onPart = (part: any): unknown[] => part ? [
    part.content, part.label, part.title, part.description, part.placeholder,
    ...lists(part.components, part.items, part.options).flatMap(onPart),
    ...onPart(part.accessory)
] : [];

const onEmbed = (embed: any): unknown[] => [
    embed?.rawTitle ?? embed?.title,
    embed?.rawDescription ?? embed?.description,
    embed?.provider?.name,
    embed?.author?.name,
    embed?.footer?.text,
    ...lists(embed?.fields).flatMap(field => [field?.rawName ?? field?.name, field?.rawValue ?? field?.value])
];

/**
 * Everything a message shows as text. It comes in two forms, with some of it under another name:
 * the way Discord's server sends it, and the way Discord keeps it once it is here.
 */
const onMessage = (message: any): unknown[] => [
    message?.content,
    ...lists(message?.embeds).flatMap(onEmbed),
    ...lists(message?.components).flatMap(onPart),
    message?.poll?.question?.text,
    ...lists(message?.poll?.answers).map(answer => answer?.poll_media?.text),
    // What it forwards
    ...lists(message?.messageSnapshots ?? message?.message_snapshots).flatMap(one => onMessage(one?.message)),
    // What it said before an edit, which Vencord's MessageLogger keeps on screen
    ...lists(message?.editHistory).map(edit => edit?.content)
];

const textOf = (message: any) => onMessage(message)
    .filter(text => typeof text === "string" && !!text)
    .map(text => (text as string).replace(/\s+/g, " "))
    // No word has a line break in it, so none is found half in one text and half in the next
    .join("\n")
    .toLowerCase();

/** When a message was sent. Its id says so, but for one that is not an id of Discord's */
function sentAt(message: any): number {
    try {
        return timeOf(message.id);
    } catch {
        return Number(new Date(message?.timestamp)) || Date.now();
    }
}

const inSpan = ([from, to]: Span, at: number) => (from === null || at >= from) && (to === null || at <= to);

/** Whether a message has one of these words in it, and was sent when that word hides */
export function hasWord(rules: Rule[], message: any): boolean {
    if (!rules.length) return false;

    const text = textOf(message);
    return !!text && rules.some(({ word, span }) => text.includes(word) && (!span || inSpan(span, sentAt(message))));
}
