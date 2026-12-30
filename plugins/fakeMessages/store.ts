/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Message } from "@vencord/discord-types";
import { ChannelStore, UserStore } from "@webpack/common";

import { once } from "../_shared/answers";
import { attachmentsFor, PickedFile } from "../_shared/files";
import { noteFake } from "../_shared/guard";
import { isMade } from "../_shared/made";
import { type Made, madeList } from "../_shared/made/list";
import { rawMessage, rawUser, recordOf } from "../_shared/made/records";
import { myId } from "../_shared/people";
import { realOf } from "../_shared/shown";
import { openEditMessage } from "./MessageModal";
import { settings } from "./settings";

/** What a message says: its text, its files, and when it was sent, in milliseconds */
interface Says {
    content: string;
    sentAt: number;
    /** Pictures, videos and files on it, in order */
    files?: PickedFile[];
}

export interface FakeMessage extends Made, Says {
    /** Shows "(edited)" */
    edited?: boolean;
    /** When it was edited, if that is another moment than when it was sent */
    editedAt?: number;
    /** Shows as if it mentioned you */
    highlight?: boolean;
    /** A forward of another message, and what that one says */
    forward?: Says & { channelId: string; messageId: string; };
    reply?: Reply;
}

/**
 * The message a reply answers, in the same chat. What it said is kept, so the line above the reply
 * is there after a restart too, before Discord has loaded that message.
 */
export interface Reply {
    messageId: string;
    authorId: string;
    content: string;
    sentAt: number;
    /** Its attachments, the way Discord gave them */
    attachments?: any[];
    /** "@ On": whoever it answers is mentioned */
    ping?: boolean;
}

// ---------------------------------------------------------------- the way Discord's server would send one

const FORWARD = 1;
const IS_FORWARD = 1 << 14;

const iso = (at: number) => new Date(at).toISOString();

function rawFiles(files: PickedFile[] = []) {
    // Discord can be asked to change one of a message's files, by its id
    for (const { id } of files) noteFake(id, () => { });
    return attachmentsFor(files, undefined);
}

/** Built like one from Discord's server, so Discord makes the same of it as of any other */
function rawFake(one: FakeMessage) {
    const { id, channelId, authorId, content, sentAt, edited, editedAt, highlight, files, forward, reply } = one;
    const guild_id = (ChannelStore.getChannel(channelId) as any)?.guild_id ?? undefined;
    const me = myId()!;

    const mentioned = new Set<string>();
    if (highlight || content.includes(`<@${me}>`)) mentioned.add(me);
    if (reply?.ping) mentioned.add(reply.authorId);

    return rawMessage({
        id,
        channel_id: channelId,
        guild_id,
        content,
        timestamp: iso(sentAt),
        edited_timestamp: edited ? iso(editedAt ?? sentAt) : null,
        author: rawUser(authorId),
        mentions: [...mentioned].map(rawUser),
        attachments: rawFiles(files),

        // A forward says nothing itself. It has the other message in it, and where that is
        ...forward && {
            flags: IS_FORWARD,
            message_reference: { type: FORWARD, channel_id: forward.channelId, message_id: forward.messageId },
            message_snapshots: [{
                message: {
                    type: 0,
                    content: forward.content,
                    attachments: rawFiles(forward.files),
                    embeds: [],
                    mentions: [],
                    mention_roles: [],
                    components: [],
                    timestamp: iso(forward.sentAt),
                    edited_timestamp: null,
                    flags: 0
                }
            }]
        },

        ...reply && {
            type: 19,
            message_reference: { type: 0, channel_id: channelId, message_id: reply.messageId, guild_id }
        }
    });
}

/** The message a reply answers, made of what was kept of it */
const kept = once(({ channelId, reply }: FakeMessage, _author: any) => recordOf(rawMessage({
    id: reply!.messageId,
    channel_id: channelId,
    content: reply!.content,
    timestamp: iso(reply!.sentAt),
    author: rawUser(reply!.authorId),
    attachments: reply!.attachments ?? []
})));

export const answeredBy = (one: FakeMessage) => one.reply && kept(one, UserStore.getUser(one.reply.authorId));

/** What to keep of a message that is answered: what it really says, whatever it shows */
export function replyOf(message: Message, ping: boolean): Reply {
    const real = realOf(message);
    return {
        messageId: real.id,
        authorId: real.author?.id,
        content: real.content ?? "",
        sentAt: +new Date(real.timestamp),
        // The files of a fake one are only there until the next restart
        attachments: real.attachments?.length && !isMade(real.channel_id, real.id) ? real.attachments.map((file: any) => ({ ...file })) : undefined,
        ping: ping || undefined
    };
}

// ---------------------------------------------------------------- all of them

/** Every fake message, by the chat it is in */
export const messages = madeList<FakeMessage>({
    plugin: "FakeMessages",
    key: "FakeMessages_Added",
    keeps: () => settings.store.persist,
    raw: rawFake,
    edit: one => openEditMessage(one),

    changed: (one, { content, timestamp, editedTimestamp, highlight, files }) => ({
        ...one,
        content: content ?? one.content,
        sentAt: timestamp ?? one.sentAt,
        edited: (editedTimestamp === undefined ? one.edited : editedTimestamp !== null) || undefined,
        editedAt: editedTimestamp ?? one.editedAt,
        highlight: (highlight ?? one.highlight) || undefined,
        // One it already had is only pointed at
        files: files ? files.map(file => one.files?.find(({ id }) => id === file.keep) ?? file) : one.files
    }),

    // The replies to one go with it, to another time or from somebody else
    follows: (other, was, { id, authorId, content, sentAt }) => other.reply?.messageId === was.id
        ? { ...other, reply: { ...other.reply, messageId: id, authorId, content, sentAt } }
        : undefined,

    part: {
        findable: () => messages.records(messages.all()),
        quotes(channelId, id) {
            const one = messages.inChat(channelId).find(({ reply }) => reply?.messageId === id);
            return one && answeredBy(one);
        }
    }
});
