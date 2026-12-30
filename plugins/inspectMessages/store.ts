/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { del, get, set } from "@api/DataStore";
import { Logger } from "@utils/Logger";
import { moment } from "@webpack/common";

import { once } from "../_shared/answers";
import { lookAt } from "../_shared/events";
import { attachmentsFor, PickedFile } from "../_shared/files";
import { noteFake, onEdit } from "../_shared/guard";
import { type Changes, changesWith } from "../_shared/made";
import { rawMessage, recordOf } from "../_shared/made/records";
import { chatOf } from "../_shared/messages";
import { myId } from "../_shared/people";
import { saved } from "../_shared/saved";
import { asShown, changed, isSafe, movedBy, type Part, problemOf, realOf, shownVersion, takePart, withChange } from "../_shared/shown";
import { settings } from "./settings";

/**
 * Messages that show something else than they say: another text, time, files or highlight.
 *
 * What was changed is kept by the message's id, and nothing is changed where Discord keeps the
 * message. This only says what one shows instead, and _shared/shown shows it like that.
 */

const logger = new Logger("InspectMessages");

const KEY = "InspectMessages_Edits";
/** Where they were kept when this plugin was called Quick Inspect */
const OLD_KEY = "QuickInspect_Edits";

/** Whoever sent it, the way Discord's server names somebody */
interface Author {
    id: string;
    username: string;
    global_name: string | null;
    discriminator: string;
    avatar: string | null;
    bot: boolean;
    public_flags: number;
}

/** What a message really says. Times are in milliseconds */
interface Original {
    content: string;
    timestamp: number;
    editedTimestamp: number | null;
    /** Whether it really mentioned you */
    mentioned?: boolean;
}

/** What shows otherwise on a message. Its times are before Fake Time moves them, as the real ones are */
export interface Edit extends Changes {
    channelId: string;
    /** For the list of them, and for search while the chat is not loaded */
    original: Original;
    author?: Author;
}

/** Every changed message by its id, the newest change last. One is never changed itself: it makes way for another */
let edits = new Map<string, Edit>();

const listeners = new Set<() => void>();
export const onChange = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));

function tell() {
    changed();
    for (const listener of [...listeners]) listener();
}

type Stored = Map<string, Edit> | Record<string, Edit>;

const disk = saved<Stored>({
    key: KEY,
    logger,
    keeps: () => settings.store.persist,
    async read() {
        const stored = await get<Stored>(KEY);
        if (stored !== undefined) return stored;

        const old = await get<Stored>(OLD_KEY);
        if (old === undefined) return null;

        // The old copy goes only once the new one is down
        await set(KEY, old);
        await del(OLD_KEY);
        return old;
    },
    take(stored) {
        const all = stored instanceof Map ? [...stored] : Object.entries(stored);
        edits = new Map([...all.filter(([, edit]) => edit?.channelId && edit.original), ...edits]);
        tell();
    },
    current: () => edits,
    clear: () => void (edits = new Map())
});

export const { load } = disk;

/** What is saved was replaced, by a sync from the cloud */
export function reload() {
    disk.invalidate();
    void disk.load().then(tell);
}

/** "Keep after restart" was switched on or off */
export function keep(on: boolean) {
    disk.keep(on);
    if (!on) del(OLD_KEY).catch(e => logger.error(`Could not delete ${OLD_KEY}`, e));
}

export const count = () => edits.size;
export const editOf = (id: string) => edits.get(id);
export const allEdits = () => [...edits].map(([id, edit]) => ({ id, edit }));

// ---------------------------------------------------------------- what one shows

/** How long after 1970 a time of Discord's is */
const ms = (time: any) => +new Date(time);

/** The same kind of time as Discord has on a message */
const timeLike = (like: any, at: number) => typeof like?.clone === "function" ? moment(at) : new Date(at);

const EVERYONE = /(?:^|[^\w<])@(?:everyone|here)/;
const mentionsMe = (text: string) => EVERYONE.test(text) || new RegExp(`<@!?${myId()}>`).test(text);

/** Whether a message shows as mentioning you when it says this and nothing else was chosen */
export function wouldMention(real: any, content: string): boolean {
    if (content === real.content) return !!real.mentioned;
    // It can mention you with more than its text: by its reply, or a role of yours
    return mentionsMe(content) || (!!real.mentioned && !mentionsMe(real.content));
}

const LINK = /https?:\/\//i;

/** What else there is on a message because of what it says */
function saying(real: any, content: string) {
    const { codedLinks, giftCodes } = recordOf(rawMessage({
        id: real.id,
        channel_id: real.channel_id,
        content,
        timestamp: new Date().toISOString(),
        author: { id: real.author?.id ?? "0", username: "" }
    }));

    // What a link shows under the text goes with the link
    const isGone = ({ url }: any) => url && LINK.test(real.content) && !content.includes(url) && (real.content.includes(url) || !LINK.test(content));
    return {
        content,
        codedLinks,
        giftCodes,
        embeds: real.embeds?.filter((embed: any) => !isGone(embed)) ?? [],
        // Message Logger shows what a message said before under it
        ...real.editHistory && { editHistory: [] }
    };
}

const rewritten = once((real: any, edit: Edit) => {
    learn(real, edit);

    const { content = real.content, timestamp, editedTimestamp, highlight } = edit;
    return withChange(real, {
        ...content !== real.content && saying(real, content),
        ...timestamp !== undefined && { timestamp: timeLike(real.timestamp, timestamp) },
        ...editedTimestamp !== undefined && { editedTimestamp: editedTimestamp === null ? null : timeLike(real.timestamp, editedTimestamp) },
        mentioned: highlight ?? wouldMention(real, content)
    });
});

const withFiles = once((message: any, edit: Edit) => {
    for (const { id, keep: isReal } of edit.files!) if (!isReal) noteFake(id, () => { });
    return withChange(message, { attachments: attachmentsFor(edit.files!, message.attachments) });
});

function rewrites(message: any) {
    const edit = edits.get(message.id);
    if (!edit) return message;

    const as = rewritten(message, edit);
    return edit.files && isSafe() ? withFiles(as, edit) : as;
}

// ---------------------------------------------------------------- what it really says

function originalOf(real: any): Original {
    return {
        content: real.content ?? "",
        timestamp: ms(real.timestamp),
        editedTimestamp: real.editedTimestamp ? ms(real.editedTimestamp) : null,
        mentioned: !!real.mentioned
    };
}

const authorOf = ({ id, username, globalName, discriminator, avatar, bot, publicFlags }: any): Author =>
    ({ id, username, global_name: globalName ?? null, discriminator: discriminator ?? "0", avatar: avatar ?? null, bot: !!bot, public_flags: publicFlags ?? 0 });

/** Whoever sent it can change it too, and older ones were kept without who that is */
function learn(real: any, edit: Edit) {
    if (edit.author && edit.original.content === real.content) return;

    edit.original = originalOf(real);
    if (real.author) edit.author = authorOf(real.author);
    disk.save();
}

/** A message that is not loaded, of what was kept of it */
const kept = (id: string, { channelId, original, author }: Edit) => recordOf(rawMessage({
    id,
    channel_id: channelId,
    content: original.content,
    timestamp: new Date(original.timestamp).toISOString(),
    edited_timestamp: original.editedTimestamp === null ? null : new Date(original.editedTimestamp).toISOString(),
    author,
    mentions: original.mentioned ? [{ id: myId(), username: "" }] : []
}));

let texts: { at: number; all: any[]; } | null = null;

/** The messages with another text, as they really are. For search, which goes by what they show */
function withOtherText(): any[] {
    if (texts?.at !== shownVersion()) {
        const all = [...edits]
            .filter(([, { content, author }]) => content !== undefined && author)
            .map(([id, edit]) => chatOf(edit.channelId)?.get(id, true) ?? kept(id, edit));
        texts = { at: shownVersion(), all };
    }
    return texts.all;
}

// ---------------------------------------------------------------- what is sent to Discord

/**
 * Discord's own Edit begins with the text on screen, and what is in that box is sent when you save.
 * So for a message that shows another one it begins with what the message really says.
 */
function editRealText(action: any) {
    if (action.type !== "MESSAGE_START_EDIT") return;

    const edit = edits.get(action.messageId);
    if (edit?.content === undefined || action.content !== edit.content) return;
    action.content = chatOf(edit.channelId)?.get(action.messageId, true)?.content ?? edit.original.content;
}

/**
 * Taking a file off your own message sends the ones that stay, and changing one sends all of them.
 * That goes by the files on screen. What is sent here is about the ones it really has.
 */
function changeRealFiles(channelId: string, id: string, body: any) {
    const edit = edits.get(id);
    const real = edit?.files && chatOf(channelId)?.get(id, true);
    if (!real || !Array.isArray(body.attachments)) return undefined;

    const sent = new Map<string, any>(body.attachments.map((file: any) => [String(file.id), file]));
    const isTakenOff = ({ id, keep: own }: PickedFile) => !sent.has(own ?? id);
    const gone = edit!.files!.filter(isTakenOff);
    if (gone.length) void put([[id, { ...edit!, files: edit!.files!.filter(file => !isTakenOff(file)) }]]);

    const isGone = ({ id }: any) => gone.some(file => file.keep === id);
    const isChanged = ({ id }: any) => Object.keys(sent.get(id) ?? {}).length > 1;
    const own: any[] = real.attachments;
    // Only about files that Discord does not have
    if (!own.some(isGone) && (gone.length || !own.some(isChanged))) return null;

    return { ...body, attachments: own.filter(file => !isGone(file)).map(file => sent.get(file.id) ?? { id: file.id }) };
}

// ---------------------------------------------------------------- on and off

const part: Part = { plugin: "InspectMessages", rewrites, rewritten: withOtherText };

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => disk.problem() || problemOf(part);

let undoStart: (() => void)[] = [];

export async function start() {
    undoStart = [takePart(part), lookAt(editRealText), onEdit(changeRealFiles)];
    await load();
}

export function stop() {
    for (const undo of undoStart) undo();
    undoStart = [];
}

changesWith({
    of: id => undoStart.length ? edits.get(id) : undefined,
    drop: id => edits.has(id) ? put([[id, undefined]]) : () => { }
});

// ---------------------------------------------------------------- changing them

/** Have these show otherwise, or as they really are. Hand back how to undo exactly that */
function put(what: [id: string, edit: Edit | undefined][]): () => void {
    const before = what.map(([id]): [string, Edit | undefined] => [id, edits.get(id)]);

    for (const [id, edit] of what) {
        edits.delete(id);
        if (edit) edits.set(id, edit);
    }

    disk.save();
    tell();
    return () => void put(before);
}

/** Show these as they really are again */
export const revert = (...ids: string[]) => put(ids.map(id => [id, undefined]));

/** The times in the window go down to the second */
const isSameTime = (a: number | null, b: number | null) => a === b || (a !== null && b !== null && Math.floor(a / 1000) === Math.floor(b / 1000));

export interface Shows {
    content: string;
    /** When it shows as sent, and as edited. In a chat that is moved in time, that is after the move */
    sentAt: number;
    editedAt: number | null;
    /** Whether it shows as mentioning you, or undefined to go by what it says */
    highlight?: boolean;
    files: PickedFile[];
}

/**
 * Have a message show this. Only what is not so anyway is kept, and with nothing left it is no changed one.
 * Hand back how to undo it, or null when it makes no difference.
 */
export function change(message: any, { content, sentAt, editedAt, highlight, files }: Shows): (() => void) | null {
    const real = realOf(message);
    const { id, channel_id: channelId } = real;
    const original = originalOf(real);
    const moved = movedBy(channelId, id);

    const changes: Changes = {};
    if (content !== original.content) changes.content = content;

    const sent = sentAt - moved, edited = editedAt === null ? null : editedAt - moved;
    if (!isSameTime(sent, original.timestamp)) changes.timestamp = sent;
    if (!isSameTime(edited, original.editedTimestamp)) changes.editedTimestamp = edited;

    if (highlight !== undefined && highlight !== wouldMention(real, content)) changes.highlight = highlight;

    const own: any[] = real.attachments ?? [];
    if (files.length !== own.length || files.some((file, i) => file.keep !== own[i].id)) changes.files = files;

    const edit = Object.keys(changes).length ? { channelId, original, author: authorOf(real.author), ...changes } : undefined;
    return edit || edits.has(id) ? put([[id, edit]]) : null;
}

/** A message as its window needs it: what it shows, what it really has, and what was changed */
export function lookInto(message: any) {
    const real = realOf(message);
    const shows = asShown(real);
    const moved = movedBy(real.channel_id, real.id);
    return {
        real,
        content: shows.content ?? "",
        sentAt: ms(shows.timestamp),
        editedAt: shows.editedTimestamp ? ms(shows.editedTimestamp) : null,
        /** When it was really sent, as that shows in its chat */
        reallySentAt: ms(real.timestamp) + moved,
        edit: edits.get(real.id)
    };
}
