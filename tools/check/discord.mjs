// A small Discord for the tests: the stores the Hide plugins work on, keeping and telling things
// the way Discord's own do. None of Discord's code is in here or run.

/** Stores and the dispatcher, with everything that is ever dispatched kept in `said` */
function flux() {
    const stores = [];
    const subscriptions = {};
    const said = [];
    const changed = new Set();
    const queue = [];
    let dispatching = false;
    let held = false;
    let paused = false;
    let sending = false;

    function emit() {
        if (held || paused || sending) return;
        sending = true;
        while (changed.size) {
            const now = [...changed];
            changed.clear();
            for (const store of now) for (const run of [...store.listeners]) run();
        }
        sending = false;
    }

    class Store {
        static getAll = () => stores;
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

/**
 * Discord with these DMs. Each is { id, with: userId } or { id, group: name, with: [userIds] },
 * and `last` says when the newest message in it was sent.
 *
 * `relationships` are your friends, requests and blocks, as { id, type, nickname, since, ... }. With
 * `loading` it is not there yet: a plugin that waits for any of it gets it on `load()`.
 */
export function fakeDiscord({ dms = [], relationships = [], me = "me", path = "/channels/@me", loading = false } = {}) {
    const { Store, Emitter, dispatcher, stores, said } = flux();
    const location = { pathname: path };

    const record = ({ id, with: who, group, last = 0 }) => ({ id, type: group ? 3 : 1, name: group ?? "", recipients: [who].flat(), last });

    // What the server has: closing a DM takes it off, a message puts it back
    const server = new Map(dms.map(dm => [dm.id, record(dm)]));

    friendStores(Store);
    /** What Discord's server was asked to do about somebody */
    const sent = [];
    const ask = way => (...asked) => void sent.push([way, ...asked.filter(one => typeof one !== "function")]);
    const actions = { addRelationship: ask("add"), removeRelationship: ask("remove"), updateRelationship: ask("rename") };

    /** Whoever waits for something that is not there yet */
    const waiting = [];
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
            this.private[channelId].last = message.at;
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
        getMentionCount(id) { return this.counts.get(id) ?? 0; }
        getMentionChannelIds() { return [...this.counts].filter(([, n]) => n > 0).map(([id]) => id); }
    }
    const ReadStateStore = new Reads("ReadStateStore");
    ReadStateStore.on = {
        MESSAGE_CREATE({ channelId, message }) {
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
        getUser(id) { return this.users.get(id) ?? { id, username: `user${id}` }; }
        getCurrentUser() { return this.users.get(me); }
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
        said,
        sent,
        actions,
        notified,
        location,
        isPaused: Emitter.isPaused,

        /** More of Discord's code is there. Whoever waited for something in it has it now */
        load() {
            loading = false;
            for (const run of waiting.splice(0)) run();
        },
        dispatch: dispatcher.dispatch,
        go,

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
        const all = loading ? [] : Array.isArray(filter) ? [dispatcher, discord.actions].filter(one => filter.every(name => typeof one[name] === "function")) : [discord.stores[filter]];
        if (all[0]) found(all[0]);
        else waiting.push(() => waitFor(filter, found));
    }

    /** What a plugin finds when it imports from Vencord */
    discord.modules = {
        "@webpack": {
            waitFor,
            filters: { byStoreName: name => name },
            // Only for those that begin while it is loading. The rest begin once it has connected
            ...loading && { onceReady }
        },
        "@webpack/common": {
            ...discord.stores,
            Flux: { Store, Emitter },
            FluxDispatcher: dispatcher,
            NavigationRouter: { transitionTo: go }
        }
    };

    return discord;
}
