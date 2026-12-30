// The chats of the small Discord in discord.mjs: what its server has of each, and what is loaded of
// that. It loads, keeps and hands out messages the way Discord's own does.

export const compare = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** A message as Discord keeps it. Never changed, a changed one is another one */
class Message {
    constructor(from) { Object.assign(this, from); }
    merge(change) { return new Message({ ...this, ...change }); }
}

/** What was loaded and is set aside, to be had again without asking the server */
class Aside {
    _messages = [];
    get(id) { return this._messages.find(one => one.id === id); }
}

/** What is loaded of one chat. Never changed either */
class Chat {
    _array = [];
    _before = new Aside();
    _after = new Aside();
    ready = false;
    loadingMore = false;
    hasMoreBefore = true;
    hasMoreAfter = false;
    jumpTargetId = null;

    constructor(channelId) { this.channelId = channelId; }
    mutate(change) { return Object.assign(new Chat(this.channelId), this, change); }
    #all() { return [...this._before._messages, ...this._array, ...this._after._messages]; }

    get length() { return this._array.length; }
    toArray() { return [...this._array]; }
    forEach(run, self) { this._array.forEach(run, self); }
    map(run, self) { return this._array.map(run, self); }
    filter(test, self) { return this._array.filter(test, self); }
    some(test, self) { return this._array.some(test, self); }
    reduce(run, from) { return this._array.reduce(run, from); }
    getByIndex(at) { return this._array[at]; }
    indexOf(id) { return this._array.findIndex(one => one.id === id); }
    getAfter(id) { return this._array[this._array.indexOf(this.get(id)) + 1] ?? null; }
    first() { return this._array[0]; }
    last() { return this._array.at(-1); }
    get(id, aside = false) { return this._array.find(one => one.id === id) ?? (aside ? this._before.get(id) ?? this._after.get(id) : undefined); }
    has(id, aside = true) { return !!this.get(id, aside); }
    forAll(run, self) { this.#all().forEach(run, self); }
    findOldest(test) { return this.#all().find(test); }
    findNewest(test) { return this.#all().findLast(test); }
    hasPresent() { return !this.hasMoreAfter; }
}

/**
 * The chats, as { id: [messages, oldest first] }. `toLoad` is where a plugin changes what is loaded, and
 * `ask` what the server is asked for.
 */
export function chatStores({ Store, dispatcher, chats, toLoad, ask, me }) {
    const server = new Map(Object.entries(chats).map(([id, list]) => [id, list.map(one => ({ channel_id: id, content: "", author: { id: "1" }, ...one }))]));
    const kept = new Map();

    const MessageCache = {
        get: id => kept.get(id),
        getOrCreate: id => kept.get(id) ?? new Chat(id),
        commit: chat => void kept.set(chat.channelId, chat),
        clear: id => void kept.delete(id)
    };

    class Messages extends Store {
        getMessages(id) { return MessageCache.getOrCreate(id); }
        getMessage(chat, id) { return MessageCache.getOrCreate(chat).get(id); }
        getLastMessage(id) { return this.getMessages(id).toArray().at(-1); }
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
            const more = messages.map(one => new Message(one)).reverse();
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
        MESSAGE_CREATE({ channelId, message }) {
            return change(channelId, chat => !chat.hasMoreAfter && {
                _array: [...chat._array.filter(one => one.id !== message.id && one.id !== message.nonce), new Message(message)]
            });
        },
        MESSAGE_UPDATE({ message }) {
            return change(message.channel_id, chat => chat.has(message.id, false) && { _array: chat._array.map(one => one.id === message.id ? one.merge(message) : one) });
        },
        MESSAGE_DELETE({ channelId, id }) {
            return change(channelId, chat => chat.has(id, false) && { _array: chat._array.filter(one => one.id !== id) });
        }
    };

    /** What the server was asked for, in order */
    const asked = [];

    /** Ask the server for some of a chat: its newest, more before or after a message, or what is around one */
    async function fetchMessages(load) {
        const { channelId, before, after, limit = 50, jump, truncate } = toLoad(load);
        MessageCache.commit(MessageCache.getOrCreate(channelId).mutate({ loadingMore: true, ready: !jump && MessageCache.getOrCreate(channelId).ready }));
        const query = ask(channelId, { before, after, limit, around: jump?.messageId, preload: undefined, feature: undefined });
        asked.push({ channelId, ...JSON.parse(JSON.stringify(query)) });
        await null;

        const all = [...server.get(channelId) ?? []].sort((a, b) => compare(a.id, b.id));
        const from = query.before ? all.filter(one => compare(one.id, query.before) < 0).slice(-limit)
            : query.after ? all.filter(one => compare(one.id, query.after) > 0).slice(0, limit)
                : query.around ? all.slice(Math.max(0, all.findIndex(one => one.id === query.around) - limit / 2)).slice(0, limit)
                    : all.slice(-limit);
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

    return {
        MessageCache,
        MessageStore,
        loader: { fetchMessages, jumpToPresent() { } },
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
