// The chats of the small Discord in discord.mjs: what its server has of each, and what is loaded of
// that. It loads, keeps and hands out messages the way Discord's own does.

export const compare = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

const START = 1420070400000;
const timeOf = id => /^\d+$/.test(id) ? Number(BigInt(id) >> 22n) + START : 0;

const byId = list => Object.fromEntries(list.map(one => [one.id, one]));
const time = at => at ? new Date(at) : null;

/** What the server sends, in the names Discord goes by itself. Only what was sent, as a change leaves the rest as it was */
const INSIDE = {
    timestamp: at => ({ timestamp: time(at) }),
    edited_timestamp: at => ({ editedTimestamp: time(at) }),
    message_reference: messageReference => ({ messageReference }),
    message_snapshots: all => ({ messageSnapshots: all.map(({ message }) => ({ message: inside(message) })) }),
    sticker_items: stickerItems => ({ stickerItems }),
    webhook_id: webhookId => ({ webhookId }),
    mentions: all => ({ mentions: all.map(one => one.id ?? one) }),
    mention_everyone: mentionEveryone => ({ mentionEveryone }),
    call: call => ({ call: call && { participants: call.participants, endedTimestamp: time(call.ended_timestamp), duration: null } })
};
const inside = raw => Object.assign({}, ...Object.entries(raw).map(([name, value]) => INSIDE[name]?.(value) ?? { [name]: value }));

/** A message as Discord keeps it. Never changed, a changed one is another one */
class Message {
    constructor(from) { Object.assign(this, from); }
    merge(change) { return new Message({ ...this, ...change }); }
    set(name, value) { return this.merge({ [name]: value }); }
    isEdited() { return this.editedTimestamp != null; }
    /** As when you put one on it yourself */
    addReaction(emoji, me = false) {
        const isThis = one => one.emoji.name === emoji.name && one.emoji.id === emoji.id;
        const before = this.reactions.find(isThis) ?? { emoji, count: 0, me: false };
        const now = { ...before, count: before.count + 1, me: before.me || me };
        return this.set("reactions", this.reactions.some(isThis) ? this.reactions.map(one => isThis(one) ? now : one) : [...this.reactions, now]);
    }
}

/** The ends of the links to this in a text, which Discord shows something for under the message */
const linksIn = (text, host) => [...text.matchAll(new RegExp(`${host}/(\\w+)`, "g"))].map(([, code]) => code);

const EMPTY = { content: "", attachments: [], embeds: [], mentions: [], reactions: [], messageSnapshots: [], stickerItems: [], editedTimestamp: null, mentioned: false, state: "SENT", type: 0 };

/** What was loaded and is set aside, to be had again without asking the server */
class Aside {
    _messages = [];
    _map = {};
    wasAtEdge = false;
    static of(messages) { return Object.assign(new Aside(), { _messages: messages, _map: byId(messages) }); }
    get length() { return this._messages.length; }
    get(id) { return this._map[id]; }
    has(id) { return !!this._map[id]; }
    forEach(run, self) { this._messages.forEach(run, self); }
}

/** What is loaded of one chat. Never changed either */
class Chat {
    _array = [];
    _map = {};
    _before = new Aside();
    _after = new Aside();
    ready = false;
    loadingMore = false;
    hasMoreBefore = true;
    hasMoreAfter = false;
    jumpTargetId = null;

    constructor(channelId) { this.channelId = channelId; }
    mutate(change) {
        const next = Object.assign(new this.constructor(this.channelId), this, change);
        next._map = byId(next._array);
        return next;
    }

    get length() { return this._array.length; }
    toArray() { return [...this._array]; }
    forEach(run, self, backwards = false) { (backwards ? this._array.toReversed() : this._array).forEach(run, self); }
    map(run, self) { return this._array.map(run, self); }
    filter(test, self) { return this._array.filter(test, self); }
    some(test, self) { return this._array.some(test, self); }
    reduce(run, from) { return this._array.reduce(run, from); }
    getByIndex(at) { return this._array[at]; }
    indexOf(id) { return this._array.findIndex(one => one.id === id); }
    getAfter(id) { return this._array[this._array.indexOf(this.get(id)) + 1] ?? null; }
    first() { return this._array[0]; }
    last() { return this._array.at(-1); }
    get(id, aside = false) { return this._map[id] ?? (aside ? this._before.get(id) ?? this._after.get(id) : undefined); }
    has(id, aside = true) { return !!this.get(id, aside); }
    forAll(run, self) { for (const some of [this._before, this._array, this._after]) some.forEach(run, self); }
    findOldest(test) { return [...this._before._messages, ...this._array, ...this._after._messages].find(test); }
    findNewest(test) { return [...this._before._messages, ...this._array, ...this._after._messages].findLast(test); }
    hasPresent() { return !this.hasMoreAfter; }
}

/**
 * The chats, as { id: [messages, oldest first] }. `toLoad` is where a plugin changes what is loaded,
 * `ask` what the server is asked for, and `userOf` hands out whoever Discord knows by that id.
 */
export function chatStores({ Store, dispatcher, chats, toLoad, ask, me, userOf, api }) {
    const server = new Map(Object.entries(chats).map(([id, list]) => [id, list.map(one => ({ channel_id: id, content: "", author: { id: "1" }, ...one }))]));
    const kept = new Map();

    /** What Discord makes of a message the server sent */
    function recordOf(raw) {
        const { mentions = [], mentionEveryone, ...one } = { ...EMPTY, timestamp: new Date(timeOf(raw.id)), ...inside(raw) };
        const author = (!one.webhookId && userOf(raw.author?.id)) || raw.author;
        return new Message({
            ...one,
            author,
            mentions,
            mentionEveryone,
            mentioned: !!mentionEveryone || mentions.includes(me),
            codedLinks: linksIn(one.content, "discord.gg").map(code => ({ type: "INVITE", code })),
            giftCodes: linksIn(one.content, "discord.gift")
        });
    }

    class MessageCache extends Chat {
        static get(id) { return kept.get(id); }
        static getOrCreate(id) { return kept.get(id) ?? new MessageCache(id); }
        static commit(chat) { kept.set(chat.channelId, chat); }
        static clear(id) { kept.delete(id); }

        receiveMessage(raw) {
            return this.mutate({ _array: [...this._array.filter(one => one.id !== raw.id && one.id !== raw.nonce), recordOf(raw)] });
        }
    }

    class Messages extends Store {
        getMessages(id) { return MessageCache.getOrCreate(id); }
        getMessage(chat, id) { return MessageCache.getOrCreate(chat).get(id); }
        getLastMessage(id) { return this.getMessages(id).toArray().at(-1); }
        getLastEditableMessage(id) { return this.getMessages(id).toArray().findLast(one => one.author.id === me && one.state === "SENT"); }
    }
    const MessageStore = new Messages("MessageStore");

    /** Pages that did not go on from what was loaded by the time they came, which Discord throws away */
    const stale = [];
    const change = (id, how) => {
        const chat = kept.get(id);
        const next = chat?.ready && how(chat);
        if (!next) return false;
        MessageCache.commit(chat.mutate(next));
    };

    MessageStore.on = {
        CONNECTION_OPEN() { kept.clear(); },
        LOAD_MESSAGES_SUCCESS({ channelId, messages, isBefore, isAfter, before, after, hasMoreBefore, hasMoreAfter, jump, truncate }) {
            const chat = MessageCache.getOrCreate(channelId);
            const more = messages.map(recordOf).reverse();
            const goesOn = !jump && chat.ready && isBefore !== isAfter;

            if (goesOn && (isBefore ? chat.first() : chat.last())?.id !== (isBefore ? before : after)) {
                stale.push({ before, after });
                return void MessageCache.commit(chat.mutate({ loadingMore: false }));
            }

            const added = goesOn ? more.filter(one => !chat.has(one.id, false)) : more;
            const all = !goesOn ? added : isBefore ? [...added, ...chat._array] : [...chat._array, ...added];
            // With many loaded, those far from what is looked at are set aside
            const cut = goesOn && truncate != null && all.length > 120;

            MessageCache.commit(chat.mutate({
                _array: !cut ? all : isBefore ? all.slice(0, 60) : all.slice(-60),
                hasMoreBefore: (cut && isAfter) || (goesOn && isAfter ? chat.hasMoreBefore : hasMoreBefore),
                hasMoreAfter: (cut && isBefore) || (goesOn && isBefore ? chat.hasMoreAfter : hasMoreAfter),
                jumpTargetId: jump?.messageId ?? null,
                ready: true,
                loadingMore: false
            }));
        },
        LOAD_MESSAGES_SUCCESS_CACHED({ channelId, jump }) {
            return change(channelId, () => ({ jumpTargetId: jump?.messageId ?? null, loadingMore: false }));
        },
        MESSAGE_CREATE({ channelId, message }) {
            return change(channelId, chat => !chat.hasMoreAfter && chat.receiveMessage(message));
        },
        MESSAGE_UPDATE({ message }) {
            return change(message.channel_id, chat => chat.has(message.id, false) && { _array: chat._array.map(one => one.id === message.id ? one.merge(inside(message)) : one) });
        },
        MESSAGE_DELETE({ channelId, id }) {
            return change(channelId, chat => chat.has(id, false) && { _array: chat._array.filter(one => one.id !== id) });
        }
    };

    // The messages that replies answer. Only looked up as a reply comes in, or you begin one
    class Referenced extends Store {
        kept = new Map();
        put({ channel_id, id }, answer) { this.kept.set(channel_id + ":" + id, answer); }
        take(raw) {
            if (this.kept.has(raw.channel_id + ":" + raw.id)) this.put(raw, { state: 0, message: recordOf(raw) });
            if (raw.type !== 19) return;

            const { channel_id, message_id: id } = raw.message_reference;
            const message = raw.referenced_message ? recordOf(raw.referenced_message) : MessageStore.getMessage(channel_id, id);
            this.put({ channel_id, id }, message ? { state: 0, message } : raw.referenced_message === null ? { state: 2 } : UNKNOWN);
        }
        getMessage(channelId, id) { return this.kept.get(channelId + ":" + id) ?? UNKNOWN; }
        getMessageByReference(to) { return this.getMessage(to?.channel_id, to?.message_id); }
    }
    const UNKNOWN = { state: 1 };
    new Referenced("ReferencedMessageStore").on = {
        LOAD_MESSAGES_SUCCESS({ messages }) { messages.forEach(this.take, this); },
        MESSAGE_CREATE({ message }) { this.take(message); },
        CREATE_PENDING_REPLY({ message }) { this.put(message, { state: 0, message }); }
    };

    /** What the server was asked for, in order */
    const asked = [];

    /** The server's own answer when it is asked for some of a chat */
    api.answers.push(({ url, query }) => {
        const [, channelId] = /^\/channels\/(\d+)\/messages$/.exec(url) ?? [];
        if (!channelId) return;

        const { before, after, around, limit } = query;
        asked.push({ channelId, ...JSON.parse(JSON.stringify(query)) });
        const all = [...server.get(channelId) ?? []].sort((a, b) => compare(a.id, b.id));
        const from = before ? all.filter(one => compare(one.id, before) < 0).slice(-limit)
            : after ? all.filter(one => compare(one.id, after) > 0).slice(0, limit)
                : around ? all.slice(Math.max(0, all.findLastIndex(one => compare(one.id, around) <= 0) - limit / 2)).slice(0, limit)
                    : all.slice(-limit);
        return from.toReversed();
    });

    /** Ask the server for some of a chat: its newest, more before or after a message, or what is around one */
    async function fetchMessages(load) {
        const { channelId, before, after, limit = 50, jump, truncate } = toLoad(load);
        const there = MessageStore.getMessages(channelId);
        // It is on screen already
        if (jump && there.ready && there.has(jump.messageId, false)) return dispatcher.dispatch({ type: "LOAD_MESSAGES_SUCCESS_CACHED", channelId, jump });

        MessageCache.commit(MessageCache.getOrCreate(channelId).mutate({ loadingMore: true, ready: !jump && MessageCache.getOrCreate(channelId).ready }));
        const query = ask(channelId, { before, after, limit, around: jump?.messageId, preload: undefined, feature: undefined });
        const { body } = await api.RestAPI.get({ url: `/channels/${channelId}/messages`, query });

        const from = body.toReversed();
        const all = [...server.get(channelId) ?? []].sort((a, b) => compare(a.id, b.id));
        const full = from.length === limit;

        dispatcher.dispatch({
            type: "LOAD_MESSAGES_SUCCESS",
            channelId, before, after, limit, jump, truncate,
            messages: [...from].reverse(),
            isBefore: !!before,
            isAfter: !!after,
            hasMoreBefore: jump ? from[0] !== all[0] : !after && full,
            hasMoreAfter: jump ? from.at(-1) !== all.at(-1) : !!after && full
        });
    }

    const urlOf = (channelId, id) => `/channels/${channelId}/messages/${id}`;
    const startEdit = (channelId, messageId, content) => dispatcher.dispatch({ type: "MESSAGE_START_EDIT", channelId, messageId, content });

    /** What Discord does with a message when you ask it to */
    const actions = {
        fetchMessages,
        jumpToPresent() { },
        startEditMessage: startEdit,
        startEditMessageRecord: (channelId, { id, content }) => startEdit(channelId, id, content),
        async deleteMessage(channelId, id) {
            await api.RestAPI.del({ url: urlOf(channelId, id) });
            dispatcher.dispatch({ type: "MESSAGE_DELETE", channelId, id });
        },
        patchMessageAttachments: (channelId, id, attachments) => api.RestAPI.patch({ url: urlOf(channelId, id), body: { attachments } }),
        getSendMessageOptionsForReply: reply => reply ? { messageReference: { channel_id: reply.channel.id, message_id: reply.message.id } } : {},
        /** Shown right away, and only then asked of the server */
        react(channelId, messageId, name, { on = true, by = me, type = 0 } = {}) {
            const emoji = { id: null, name, animated: false };
            dispatcher.dispatch({ type: `MESSAGE_REACTION_${on ? "ADD" : "REMOVE"}`, channelId, messageId, userId: by, emoji, optimistic: true, colors: [], reactionType: type });
            return api.RestAPI[on ? "put" : "del"]({ url: `${urlOf(channelId, messageId)}/reactions/${name}/@me` });
        },
        ack: (channelId, id) => api.RestAPI.post({ url: urlOf(channelId, id) + "/ack", body: { token: "t" } })
    };

    return {
        MessageCache,
        MessageStore,
        recordOf,
        Aside,
        actions,
        asked,
        stale,
        me,

        /** Look at a chat. What is loaded already is not asked for again */
        async read(id) {
            if (!kept.get(id)?.ready) await fetchMessages({ channelId: id });
        },
        /** Scroll to the top or the bottom of what is loaded, for more. Says whether there is any */
        async more(id, back = true, limit = 50) {
            const chat = MessageStore.getMessages(id);
            if (!(back ? chat.hasMoreBefore : chat.hasMoreAfter)) return false;
            await fetchMessages({ channelId: id, limit, truncate: true, ...back ? { before: chat.first().id } : { after: chat.last().id } });
            return true;
        },
        /** Something new in a chat, from somebody or from you on your phone */
        send(id, message) {
            const whole = { channel_id: id, content: "", author: { id: "1" }, ...message };
            server.set(id, [...server.get(id) ?? [], whole]);
            dispatcher.dispatch({ type: "MESSAGE_CREATE", channelId: id, message: whole });
        },
        edit(id, message) {
            server.set(id, server.get(id).map(one => one.id === message.id ? { ...one, ...message } : one));
            dispatcher.dispatch({ type: "MESSAGE_UPDATE", message: { channel_id: id, ...message } });
        },
        /** What a chat shows, by id */
        shown: id => MessageStore.getMessages(id).map(one => one.id)
    };
}
