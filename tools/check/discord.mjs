// A small Discord for the tests: the stores the Hide plugins work on, keeping and telling things
// the way Discord's own do. None of Discord's code is in here or run.

import { chatStores } from "./chats.mjs";

/** Stores and the dispatcher, with everything that is ever dispatched kept in `said` */
function flux() {
    const stores = [];
    const subscriptions = {};
    const said = [];
    const changed = new Set();
    const queue = [];
    const interceptors = [];
    let dispatching = false;
    let held = false;
    let paused = false;
    let sending = false;

    function emit() {
        if (held || paused || sending) return;
        sending = true;
        while (changed.size) {
            Store.draws++;
            const now = [...changed];
            changed.clear();
            for (const store of now) for (const run of [...store.listeners]) run();
        }
        sending = false;
    }

    class Store {
        static getAll = () => stores;
        /** How many times Discord drew something again */
        static draws = 0;
        listeners = new Set();
        on = {};

        constructor(name) {
            this.name = name;
            stores.push(this);
        }
        getName() { return this.name; }
        addChangeListener(run) { this.listeners.add(run); }
        removeChangeListener(run) { this.listeners.delete(run); }
        emitChange() {
            changed.add(this);
            if (!dispatching) emit();
        }
    }

    const dispatcher = {
        isDispatching: () => dispatching,
        // Shown everything first, and there for good. One that says true and it was never said
        addInterceptor: look => void interceptors.push(look),
        subscribe: (type, run) => void (subscriptions[type] ??= new Set()).add(run),
        unsubscribe: (type, run) => void subscriptions[type]?.delete(run),
        // One started inside another waits its turn, and what changed is told once, at the end
        dispatch(action) {
            queue.push(action);
            if (dispatching) return;

            dispatching = true;
            try {
                while (queue.length) {
                    const next = queue.shift();
                    if (interceptors.some(look => look(next))) continue;
                    said.push(next);
                    for (const store of stores) if (store.on[next.type] && store.on[next.type].call(store, next) !== false) changed.add(store);
                    for (const run of [...subscriptions[next.type] ?? []]) run(next);
                }
            } finally {
                dispatching = false;
            }
            emit();
        }
    };

    const Emitter = {
        batched(run) {
            if (held) return run();
            held = true;
            try { return run(); } finally {
                held = false;
                emit();
            }
        },
        isPaused: () => paused,
        pause: () => void (paused = true),
        resume() {
            paused = false;
            emit();
        }
    };

    return { Store, Emitter, dispatcher, stores, said };
}

const isPrivate = channel => channel?.type === 1 || channel?.type === 3;

const FRIEND = 1, BLOCKED = 2, INCOMING = 3, OUTGOING = 4;

/** Who is what to you, kept and counted the way Discord does it */
function friendStores(Store) {
    class Relationships extends Store {
        types = new Map();
        nicknames = {};
        sinces = {};
        notes = {};
        apps = {};
        spam = new Set();
        ignored = new Set();
        ignoredRequests = new Set();
        counts = {};
        kept = {};
        version = 0;

        of(type) { return [...this.types].filter(([, one]) => one === type).map(([id]) => id); }

        /** Its numbers, and the lists it hands out until something changes */
        settle() {
            this.kept = {};
            this.counts = { spam: this.spam.size, ignored: this.ignoredRequests.size };
            this.counts.pending = Math.max(0, this.of(INCOMING).length - this.counts.spam - this.counts.ignored);
            this.version++;
        }
        /** Take somebody over exactly as they were sent */
        put({ id, type, nickname, since, note, isSpamRequest, userIgnored, originApplicationId }) {
            this.types.set(id, type);
            for (const [all, value] of [[this.nicknames, nickname], [this.sinces, since], [this.notes, note], [this.apps, originApplicationId]]) {
                if (value == null) delete all[id];
                else all[id] = value;
            }
            this.spam[isSpamRequest ? "add" : "delete"](id);
            this.ignored[userIgnored ? "add" : "delete"](id);
            if (!userIgnored) this.ignoredRequests.delete(id);
            else if (type === INCOMING) this.ignoredRequests.add(id);
        }
        drop(id, stillIgnored) {
            for (const all of [this.nicknames, this.sinces, this.notes, this.apps]) delete all[id];
            for (const all of [this.types, this.spam, this.ignoredRequests, ...stillIgnored ? [] : [this.ignored]]) all.delete(id);
        }

        getRelationshipType(id) { return this.types.get(id) ?? 0; }
        isFriend(id) { return this.types.get(id) === FRIEND; }
        isBlocked(id) { return this.types.get(id) === BLOCKED; }
        isIgnored(id) { return this.types.get(id) !== BLOCKED && this.ignored.has(id); }
        isSpam(id) { return this.spam.has(id); }
        isBlockedOrIgnored(id) { return this.isBlocked(id) || this.isIgnored(id); }
        isBlockedForMessage(message) { return this.types.get(message.author?.id) === BLOCKED || this.isBlocked(message.interactionMetadata?.user?.id); }
        isUnfilteredPendingIncoming(id) { return this.types.get(id) === INCOMING && !this.isSpam(id) && !this.isIgnored(id); }
        getMutableRelationships() { return this.types; }
        getVersion() { return this.version; }
        getNickname(id) { return this.nicknames[id]; }
        getSince(id) { return this.sinces[id]; }
        getSinces() { return this.sinces; }
        getNote(id) { return this.notes[id]; }
        getOriginApplicationId(id) { return this.apps[id]; }
        getFriendIDs() { return this.kept.friends ??= this.of(FRIEND); }
        getBlockedIDs() { return this.kept.blocked ??= this.of(BLOCKED); }
        getIgnoredIDs() { return this.kept.ignored ??= [...this.ignored].filter(id => this.isIgnored(id)); }
        getBlockedOrIgnoredIDs() { return this.kept.both ??= new Set([...this.ignored, ...this.of(BLOCKED)]); }
        getPendingCount() { return this.counts.pending; }
        getSpamCount() { return this.counts.spam; }
        getPendingIgnoredCount() { return this.counts.ignored; }
        getOutgoingCount() { return this.of(OUTGOING).length; }
        getFriendCount() { return this.of(FRIEND).length; }
        getRelationshipCount() { return this.types.size; }
    }
    const RelationshipStore = new Relationships("RelationshipStore");
    RelationshipStore.on = {
        CONNECTION_OPEN({ relationships = [] }) {
            for (const id of [...this.types.keys(), ...this.ignored]) this.drop(id);
            for (const one of relationships) this.put(one);
            this.settle();
        },
        RELATIONSHIP_ADD({ relationship }) { this.put(relationship); this.settle(); },
        RELATIONSHIP_UPDATE({ relationship }) { this.put(relationship); this.settle(); },
        RELATIONSHIP_REMOVE({ relationship }) { this.drop(relationship.id, relationship.userIgnored); this.settle(); },
        RELATIONSHIP_PENDING_INCOMING_REMOVED() { for (const id of this.of(INCOMING)) this.drop(id); this.settle(); }
    };

    // Looks at somebody only when something comes in about them, like much of Discord
    class Requests extends Store {
        rows = new Map();
        look(ids) {
            for (const id of ids) {
                const type = RelationshipStore.getRelationshipType(id);
                const isOne = type === OUTGOING || (type === INCOMING && !RelationshipStore.isSpam(id) && !RelationshipStore.isIgnored(id));
                if (isOne) this.rows.set(id, type);
                else this.rows.delete(id);
            }
        }
        getIncomingRequests() { return [...this.rows].filter(([, type]) => type === INCOMING).map(([userId]) => ({ userId })); }
        getOutgoingRequests() { return [...this.rows].filter(([, type]) => type === OUTGOING).map(([userId]) => ({ userId })); }
    }
    const FriendRequestsStore = new Requests("FriendRequestsStore");
    FriendRequestsStore.on.CONNECTION_OPEN = FriendRequestsStore.on.RELATIONSHIP_PENDING_INCOMING_REMOVED = function () {
        this.rows.clear();
        this.look(RelationshipStore.getMutableRelationships().keys());
    };
    for (const type of ["RELATIONSHIP_ADD", "RELATIONSHIP_UPDATE", "RELATIONSHIP_REMOVE"]) {
        FriendRequestsStore.on[type] = function ({ relationship }) { this.look([relationship.id]); };
    }

    // What you have in common with somebody, the same for everybody
    class Profiles extends Store {
        friends = [];
        guilds = [];
        getMutualFriends() { return this.friends; }
        getMutualFriendsCount() { return this.friends.length; }
        getMutualGuilds() { return this.guilds; }
    }
    new Profiles("UserProfileStore");
}

const CATEGORY = 4, VOICE = 2;

/** Your servers and folders, kept as a tree that counts its changes */
class Tree {
    root = { type: "root", children: [] };
    nodes = {};
    version = 0;

    add(node, to = this.root) {
        to.children = [...to.children, node];
        node.parentId = to.id;
        this.nodes[node.id] = node;
        this.version++;
        return node;
    }
    remove(node) {
        const from = this.nodes[node.parentId] ?? this.root;
        from.children = from.children.filter(one => one !== node);
        delete this.nodes[node.id];
        this.version++;
    }
    getNode(id) { return this.nodes[id]; }
    getRoots() { return this.root.children; }
    get size() { return Object.keys(this.nodes).length; }
    sortedGuildNodes() {
        const all = node => node.type === "guild" ? [node] : node.children.flatMap(all);
        return all(this.root);
    }
}

/**
 * What a server's channel list is drawn from. Made anew for each small Discord, as in the real one a
 * plugin changes what a whole kind of category answers.
 */
function channelLists() {
    /** Some of a server's channels, and which of them show. Their `level` is 4 when they do, 3 once they are opened, 2 muted */
    class Category {
        shown = null;
        constructor(record, channels) {
            this.id = record?.id;
            this.record = record;
            this.channels = Object.fromEntries(channels.map(({ level = 4, ...one }) => [one.id, { id: one.id, record: one, renderLevel: level }]));
        }
        invalidate() { this.shown = null; }
        getShownChannelIds() {
            const place = ({ record }) => record.position + (record.type === VOICE ? 1e4 : 0);
            return this.shown ??= Object.values(this.channels).filter(one => one.renderLevel === 4).sort((a, b) => place(a) - place(b)).map(one => one.id);
        }
        shouldShowEmptyCategory() { return Object.values(this.channels).some(one => one.renderLevel >= 3); }
        getRows() {
            const ids = this.getShownChannelIds();
            return !ids.length && this.shouldShowEmptyCategory() ? ["(empty)"] : ids;
        }
    }

    /** One with a name over it. Somebody who can add channels to it sees it with none in it too */
    class NamedCategory extends Category {
        shouldShowEmptyCategory() { return super.shouldShowEmptyCategory() || !Object.keys(this.channels).length; }
    }

    /** The voice channels that are not on your channel list, each category's under its name */
    class VoiceChannels extends Category {
        others = null;
        invalidate() {
            super.invalidate();
            this.others = null;
        }
        getHiddenChannelIds() { return this.others ??= Object.values(this.channels).filter(one => one.renderLevel === 3).map(one => one.id); }
        getShownChannelIds() { return this.shown ??= Object.values(this.channels).filter(one => one.renderLevel === 4).map(one => one.id); }
        getRows() {
            const ids = this.getShownChannelIds();
            return !ids.length && this.getHiddenChannelIds().length ? ["(empty)"] : ids;
        }
    }

    /** One server's. Works its rows out once, until it is told not to go by them */
    class ChannelList {
        rows = null;
        version = 0;
        constructor({ id, channels = [], apart = [] }) {
            this.id = id;
            const names = channels.filter(one => one.type === CATEGORY);
            this.noParentCategory = new Category(null, channels.filter(one => one.type !== CATEGORY && !one.parent));
            this.categories = Object.fromEntries(names.map(one => [one.id, new NamedCategory(one, channels.filter(({ parent }) => parent === one.id))]));
            this.voiceChannelsCategory = new VoiceChannels(null, apart);
            this.all = [this.noParentCategory, ...Object.values(this.categories), this.voiceChannelsCategory];
        }
        invalidate() {
            this.rows = null;
            this.version++;
            for (const one of this.all) one.invalidate();
        }
        /** As sections, each its name and the ids under it */
        getRows() { return this.rows ??= this.all.map(one => [one.record?.name, ...one.getRows()]); }
    }

    return ChannelList;
}

/** The server bar and the channel lists. Each server is { id, folder: name, channels: [...] } */
function serverStores(Store, servers) {
    const ChannelList = channelLists();

    class Bar extends Store {
        tree = new Tree();
        kept = {};
        /** The same one until the tree changes */
        once(what, make) {
            if (this.kept[what]?.version !== this.tree.version) this.kept[what] = { version: this.tree.version, made: make(this.tree) };
            return this.kept[what].made;
        }
        join({ id, folder }) {
            const box = folder && (this.tree.nodes[folder] ?? this.tree.add({ type: "folder", id: folder, name: folder, children: [] }));
            this.tree.add({ type: "guild", id, children: [] }, box || undefined);
        }
        getGuildsTree() { return this.tree; }
        getGuildFolders() {
            return this.once("folders", tree => tree.getRoots().map(node => node.type === "folder"
                ? { folderId: node.id, folderName: node.name, guildIds: node.children.map(one => one.id) }
                : { folderId: undefined, guildIds: [node.id] }));
        }
        getCompatibleGuildFolders() { return this.getGuildFolders(); }
        getFlattenedGuildIds() { return this.once("flat", tree => tree.sortedGuildNodes().map(one => one.id)); }
    }
    const SortedGuildStore = new Bar("SortedGuildStore");
    for (const one of servers) SortedGuildStore.join(one);
    SortedGuildStore.on.GUILD_CREATE = function ({ guild }) { this.join(guild); };

    class Lists extends Store {
        lists = new Map(servers.map(one => [one.id, new ChannelList(one)]));
        getGuild(id) {
            const list = this.lists.get(id);
            return { guildChannelsVersion: list.version, guildChannels: list };
        }
        getGuildWithoutChangingGuildActionRows(id) { return this.getGuild(id); }
    }
    const ChannelListStore = new Lists("ChannelListStore");
    // A new or changed channel, as Discord does it: the list is made anew
    ChannelListStore.on.CHANNEL_UPDATES = function ({ server }) { this.lists.set(server.id, new ChannelList(server)); };

    class Guilds extends Store {
        getGuild(id) { return SortedGuildStore.tree.nodes[id] && { id, name: `Server ${id}` }; }
    }
    new Guilds("GuildStore");
}

/**
 * Discord with these DMs. Each is { id, with: userId } or { id, group: name, with: [userIds] },
 * and `last` says when the newest message in it was sent.
 *
 * `relationships` are your friends, requests and blocks, as { id, type, nickname, since, ... },
 * `servers` those you are in - see serverStores(), and `chats` what was written in each, by its id -
 * see chatStores(). With `loading` it is not there yet: a plugin that
 * waits for any of it gets it on `load()`. None of the stores is handed out by any of its code, as
 * some of Discord's are not, so they are only found on Discord's own list of them.
 */
export function fakeDiscord({ dms = [], relationships = [], servers = [], chats = {}, me = "me", path = "/channels/@me", loading = false } = {}) {
    const { Store, Emitter, dispatcher, stores, said } = flux();
    const Flux = { Store, Emitter, connectStores() { } };
    const location = { pathname: path };

    const newest = id => chats[id]?.at(-1)?.id ?? null;
    const record = ({ id, with: who, group, last = 0 }) =>
        ({ id, type: group ? 3 : 1, name: group ?? "", recipients: [who].flat(), last, lastMessageId: newest(id), isPrivate: () => true, isDM: () => !group, isGroupDM: () => !!group });

    // What the server has: closing a DM takes it off, a message puts it back
    const server = new Map(dms.map(dm => [dm.id, record(dm)]));

    friendStores(Store);
    serverStores(Store, servers);

    /** Everything that is asked of Discord's server by request. Whoever is on `answers` may answer it */
    const requests = [];
    const api = {
        answers: [],
        RestAPI: Object.fromEntries(["get", "post", "put", "patch", "del"].map(method => [method, async request => {
            requests.push([method, request]);
            for (const answer of api.answers) {
                const body = answer(request, method);
                if (body) return { ok: true, status: 200, body };
            }
            return { ok: true, status: 200, body: {} };
        }]))
    };

    const written = chatStores({
        Store, dispatcher, chats, me, api,
        toLoad: load => discord.toLoad(load),
        ask: (id, query) => discord.ask(id, query),
        userOf: id => id && UserStore.getUser(id)
    });
    /** What Discord's server was asked to do about somebody */
    const sent = [];
    const ask = way => (...asked) => void sent.push([way, ...asked.filter(one => typeof one !== "function")]);
    const actions = { addRelationship: ask("add"), removeRelationship: ask("remove"), updateRelationship: ask("rename") };

    /** Whoever waits for something that is not there yet, and whoever is told as more of it is */
    const waiting = [];
    const moduleListeners = new Set();
    let connected;
    const onceReady = new Promise(done => connected = done);

    // ---- channels
    class Channels extends Store {
        private = {};
        byUser = {};
        /** DMs a message search came across. Found by id, but on no list */
        found = {};
        servers = {};

        put(channel) {
            this.private[channel.id] = channel;
            if (channel.type === 1) this.byUser[channel.recipients[0]] = channel.id;
        }
        rebuild() {
            this.private = {};
            this.byUser = {};
            for (const channel of server.values()) this.put(channel);
        }
        getMutablePrivateChannels() { return this.private; }
        getSortedPrivateChannels() { return Object.values(this.private).sort((a, b) => b.last - a.last); }
        getChannel(id) { return this.private[id] ?? this.found[id] ?? this.servers[id]; }
        getDMFromUserId(id) { return this.byUser[id]; }
    }
    const ChannelStore = new Channels("ChannelStore");
    ChannelStore.on = {
        CONNECTION_OPEN() { this.rebuild(); },
        CONNECTION_OPEN_SUPPLEMENTAL() { this.rebuild(); },
        CHANNEL_CREATE({ channel }) { this.put(channel); },
        CHANNEL_DELETE({ channel }) {
            delete this.private[channel.id];
            if (this.byUser[channel.recipients[0]] === channel.id) delete this.byUser[channel.recipients[0]];
        },
        MESSAGE_CREATE({ channelId, message }) {
            if (!this.private[channelId]) return false;
            Object.assign(this.private[channelId], { last: message.at, lastMessageId: message.id });
        }
    };

    // ---- the DM list, newest first. The same array until something in it changes
    class Sort extends Store {
        ids = [];
        sort() { this.ids = Object.values(ChannelStore.private).sort((a, b) => b.last - a.last).map(channel => channel.id); }
        getPrivateChannelIds() { return this.ids; }
    }
    const PrivateChannelSortStore = new Sort("PrivateChannelSortStore");
    for (const type of ["CONNECTION_OPEN", "CONNECTION_OPEN_SUPPLEMENTAL", "CHANNEL_CREATE", "CHANNEL_DELETE", "MESSAGE_CREATE"]) {
        PrivateChannelSortStore.on[type] = function () { this.sort(); };
    }

    // ---- what is on screen, and the call you are in
    class Selected extends Store {
        now = undefined;
        call = undefined;
        getChannelId() { return this.now; }
        getCurrentlySelectedChannelId() { return this.now; }
        getVoiceChannelId() { return this.call; }
    }
    const SelectedChannelStore = new Selected("SelectedChannelStore");
    SelectedChannelStore.on = {
        CHANNEL_SELECT({ channelId }) { this.now = channelId ?? undefined; },
        VOICE_CHANNEL_SELECT({ channelId }) { this.call = channelId ?? undefined; }
    };

    // ---- unread
    class Reads extends Store {
        counts = new Map();
        last = new Map();
        lastMessageId(id) { return this.last.get(id) ?? newest(id); }
        getMentionCount(id) { return this.counts.get(id) ?? 0; }
        getMentionChannelIds() { return [...this.counts].filter(([, n]) => n > 0).map(([id]) => id); }
        /** The first one you have not read in a chat, and when that was sent. The bar over the chat is drawn from these */
        oldest = new Map();
        getOldestUnreadMessageId(id) { return this.oldest.get(id)?.id ?? null; }
        getOldestUnreadTimestamp(id) { return this.oldest.get(id)?.at ?? 0; }
    }
    const ReadStateStore = new Reads("ReadStateStore");
    ReadStateStore.on = {
        MESSAGE_CREATE({ channelId, message }) {
            this.last.set(channelId, message.id);
            if (message.author.id === me || SelectedChannelStore.now === channelId || !isPrivate(ChannelStore.getChannel(channelId))) return false;
            this.counts.set(channelId, (this.counts.get(channelId) ?? 0) + 1);
        },
        MESSAGE_ACK({ channelId }) { this.counts.set(channelId, 0); }
    };

    // ---- the unread DMs above your servers. Only looked at again on these, as Discord does
    class Unread extends Store {
        ids = [];
        look() {
            const now = PrivateChannelSortStore.getPrivateChannelIds().filter(id => ReadStateStore.getMentionCount(id) > 0);
            if (now.join() === this.ids.join()) return false;
            this.ids = now;
        }
        getUnreadPrivateChannelIds() { return this.ids; }
    }
    const PrivateChannelReadStateStore = new Unread("PrivateChannelReadStateStore");
    PrivateChannelReadStateStore.on.CONNECTION_OPEN = function () { return this.look(); };
    for (const type of ["MESSAGE_CREATE", "MESSAGE_ACK", "CHANNEL_SELECT"]) {
        PrivateChannelReadStateStore.on[type] = function ({ channelId }) { return !!ChannelStore.private[channelId] && this.look(); };
    }

    // ---- the number on the app, added up ahead of time
    class Badge extends Store {
        total = 0;
        add() { this.total = Object.keys(ChannelStore.private).reduce((n, id) => n + ReadStateStore.getMentionCount(id), 0); }
        getTotal() { return this.total; }
    }
    const GuildReadStateStore = new Badge("GuildReadStateStore");
    for (const type of ["CONNECTION_OPEN", "MESSAGE_CREATE", "MESSAGE_ACK", "RECOMPUTE_READ_STATES"]) {
        GuildReadStateStore.on[type] = function () { this.add(); };
    }

    class HomeLink extends Store {
        link = "/channels/@me";
        getHomeLink() { return this.link; }
    }
    const AppViewStore = new HomeLink("AppViewStore");
    AppViewStore.on.CHANNEL_SELECT = function ({ guildId, channelId }) { if (!guildId) this.link = channelId ? `/channels/@me/${channelId}` : "/channels/@me"; };

    class Calls extends Store {
        calls = new Map();
        ids = new Set();
        getIncomingCalls() { return [...this.calls.values()]; }
        getIncomingCallChannelIds() { return this.ids; }
        getFirstIncomingCallId() { return this.ids.values().next().value ?? null; }
        hasIncomingCalls() { return this.ids.size > 0; }
    }
    const IncomingCallStore = new Calls("IncomingCallStore");
    IncomingCallStore.on = {
        CALL_CREATE({ channelId }) {
            this.calls.set(channelId, { channel: ChannelStore.getChannel(channelId) });
            this.ids = new Set(this.calls.keys());
        }
    };

    class Quiet extends Store {
        muted = new Set();
        allowNoMessages(channel) { return this.muted.has(channel.id); }
    }
    const UserGuildSettingsStore = new Quiet("UserGuildSettingsStore");

    class Switcher extends Store {
        history = [];
        getChannelHistory() { return this.history; }
    }
    const QuickSwitcherStore = new Switcher("QuickSwitcherStore");

    class Frecency extends Store {
        often = [];
        getFrequentlyWithoutFetchingLatest() { return this.often; }
    }
    const FrecencyStore = new Frecency("FrecencyStore");

    class Users extends Store {
        users = new Map([[me, { id: me, username: me }]]);
        /** Whoever Discord has not heard of yet. Everybody else it knows */
        strangers = new Set();
        getUser(id) {
            if (this.strangers.has(id)) return undefined;
            if (!this.users.has(id)) this.users.set(id, { id, username: `user${id}` });
            return this.users.get(id);
        }
        getUsers() { return Object.fromEntries(this.users); }
        getCurrentUser() { return this.users.get(me); }
        meet(id) {
            this.strangers.delete(id);
            this.emitChange();
        }
    }
    const UserStore = new Users("UserStore");

    const go = path => {
        location.pathname = path;
        const [, guild, channel] = /^\/channels\/([^/]+)(?:\/(\d+))?/.exec(path) ?? [];
        dispatcher.dispatch({ type: "CHANNEL_SELECT", guildId: guild === "@me" ? null : guild, channelId: channel ?? null });
    };

    /** Notifications there were, by the DM they were for */
    const notified = [];
    let clock = Math.max(0, ...dms.map(dm => dm.last ?? 0));

    const discord = {
        stores: Object.fromEntries(stores.map(store => [store.name, store])),
        chats: written,
        /** What the server is asked for is what Discord asks, unless a plugin has something to say about it */
        toLoad: load => load,
        ask: (id, query) => query,
        said,
        sent,
        requests,
        actions,
        notified,
        location,
        isPaused: Emitter.isPaused,
        draws: () => Store.draws,

        /** More of Discord's code is there. Whoever waited for something in it has it now */
        load() {
            loading = false;
            for (const run of waiting.splice(0)) run();
            for (const run of moduleListeners) run();
        },
        /** A store that is only made once what it is for is first opened, with what it can be asked */
        make(name, answers = {}) {
            class Late extends Store { }
            Object.assign(Late.prototype, answers);
            const store = new Late(name);
            discord.stores[name] ??= store;
            for (const run of moduleListeners) run();
            return store;
        },
        dispatch: dispatcher.dispatch,
        go,

        /**
         * What a plugin imports from "@webpack/common", noting in `early` whatever is asked of it before
         * load(). Nothing of Discord's is there yet then, so that would be an error in the real one.
         */
        common(early) {
            const all = discord.modules["@webpack/common"];
            return Object.fromEntries(Object.entries(all).map(([name, one]) => [name, new Proxy(one, {
                get(_, what) {
                    if (loading) early.push(`${name}.${String(what)}`);
                    return one[what];
                }
            })]));
        },
        /** Everything on connecting, in the two parts it comes in */
        connect(as = relationships) {
            dispatcher.dispatch({ type: "CONNECTION_OPEN", relationships: as });
            connected();
            dispatcher.dispatch({ type: "CONNECTION_OPEN_SUPPLEMENTAL" });
        },
        /** The DM list as it is drawn */
        list: () => PrivateChannelSortStore.getPrivateChannelIds(),
        /** The unread DMs above your servers, as last drawn */
        bubbles: null,

        /** A message, opening the DM again if it was closed: from somebody, or from you on your phone */
        message(id, author, dm) {
            if (dm) server.set(id, record({ id, ...dm }));
            if (!ChannelStore.private[id]) dispatcher.dispatch({ type: "CHANNEL_CREATE", channel: server.get(id) });

            const message = { id: String(++clock), at: clock, author: { id: author } };
            dispatcher.dispatch({ type: "MESSAGE_CREATE", channelId: id, message });
            if (author !== me && SelectedChannelStore.now !== id && !UserGuildSettingsStore.allowNoMessages(ChannelStore.getChannel(id))) notified.push(id);
        },
        read: id => dispatcher.dispatch({ type: "MESSAGE_ACK", channelId: id }),
        close(id) {
            const channel = ChannelStore.private[id];
            server.delete(id);
            dispatcher.dispatch({ type: "CHANNEL_DELETE", channel });
        },
        call: id => dispatcher.dispatch({ type: "CALL_CREATE", channelId: id }),
        join: id => dispatcher.dispatch({ type: "VOICE_CHANNEL_SELECT", channelId: id })
    };

    const draw = () => void (discord.bubbles = PrivateChannelReadStateStore.getUnreadPrivateChannelIds());
    PrivateChannelReadStateStore.addChangeListener(draw);
    draw();

    function waitFor(filter, found) {
        const matches = one => typeof filter === "function" ? filter(one) : filter.every(name => typeof one[name] === "function");
        const one = loading ? null : [dispatcher, api.RestAPI, discord.actions, written.actions, Flux].find(matches);
        if (one) found(one);
        else waiting.push(() => waitFor(filter, found));
    }

    /** What a plugin finds when it imports from Vencord */
    discord.modules = {
        "@webpack": {
            waitFor,
            moduleListeners,
            findByPropsLazy: (...names) => names.every(name => name in written.actions) ? written.actions : {},
            // Only for those that begin while it is loading. The rest begin once it has connected
            ...loading && { onceReady }
        },
        "@webpack/common": {
            ...discord.stores,
            Flux,
            FluxDispatcher: dispatcher,
            MessageCache: written.MessageCache,
            RestAPI: api.RestAPI,
            NavigationRouter: { transitionTo: go }
        }
    };

    return discord;
}
