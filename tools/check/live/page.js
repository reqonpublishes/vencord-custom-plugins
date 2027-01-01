// Runs in the page before anything of Discord's, and stands in for its server: the made-up account
// comes over a connection that never leaves the page. `LIVE` is filled in from outside.
(() => {
    if (window !== window.top) return;

    const { token, ready, supplemental, gap, settings, store } = LIVE;

    localStorage.setItem("token", JSON.stringify(token));
    if (!localStorage.getItem("VencordSettings")) localStorage.setItem("VencordSettings", JSON.stringify(settings));
    for (const [key, value] of Object.entries(store ?? {})) localStorage.setItem(key, value);

    // Whoever a request is meant for, the server on this PC gets it
    const here = url => {
        const to = new URL(url, location.href);
        if (to.host === location.host) return location.origin + to.pathname + to.search;
        return /^https?:$/.test(to.protocol) ? `${location.origin}/__live/away/${encodeURIComponent(to.origin + to.pathname)}${to.search}` : to.href;
    };
    const { open } = XMLHttpRequest.prototype;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) { return open.call(this, method, here(url), ...rest); };
    const realFetch = window.fetch;
    window.fetch = (what, how) => what instanceof Request ? realFetch(new Request(here(what.url), what), how) : realFetch(here(what), how);

    /** zlib without compressing: a header once, then stored blocks, then the mark Discord looks for */
    const packer = () => {
        let first = true;
        const text = new TextEncoder();
        return message => {
            const data = text.encode(JSON.stringify(message));
            const parts = first ? [new Uint8Array([0x78, 0x01])] : [];
            first = false;
            for (let at = 0; at < data.length; at += 65535) {
                const piece = data.subarray(at, at + 65535);
                const n = piece.length;
                parts.push(new Uint8Array([0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255]), piece);
            }
            parts.push(new Uint8Array([0, 0, 0, 255, 255]));

            const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
            let at = 0;
            for (const part of parts) { out.set(part, at); at += part.length; }
            return out.buffer;
        };
    };

    const said = [];
    let seq = 0;
    let current = null;

    class FakeSocket extends EventTarget {
        static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
        CONNECTING = 0; OPEN = 1; CLOSING = 2; CLOSED = 3;
        readyState = 0; binaryType = "blob"; bufferedAmount = 0; protocol = ""; extensions = "";
        onopen = null; onmessage = null; onclose = null; onerror = null;

        constructor(url) {
            super();
            this.url = String(url);
            this.isGateway = /gateway/.test(this.url) && !/remote-auth/.test(this.url);
            if (!this.isGateway) return;

            this.pack = this.url.includes("compress=zlib-stream") ? packer() : JSON.stringify;
            setTimeout(() => {
                this.readyState = 1;
                this.tell("open", {});
                this.give({ op: 10, s: null, t: null, d: { heartbeat_interval: 41250, _trace: ["[\"made-up\",{\"micros\":0}]"] } });
            }, 0);
        }
        tell(type, extra) {
            const event = Object.assign(new Event(type), extra);
            this["on" + type]?.(event);
            this.dispatchEvent(event);
        }
        give(message) { this.tell("message", { data: this.pack(message) }); }
        event(t, d) { this.give({ op: 0, s: ++seq, t, d }); }
        send(data) {
            let message;
            try { message = JSON.parse(data); } catch { return; }
            said.push(message);
            if (message.op === 1 || message.op === 40) return setTimeout(() => this.give({ op: 11, s: null, t: null, d: null }), 0);
            // You join a call, go to another or leave
            if (message.op === 4) {
                const { guild_id = null, channel_id = null, self_mute = false, self_deaf = false } = message.d;
                const state = { user_id: ready.user.id, session_id: ready.session_id, guild_id, channel_id, self_mute, self_deaf, self_video: false, mute: false, deaf: false, suppress: false, request_to_speak_timestamp: null };
                return setTimeout(() => this.event("VOICE_STATE_UPDATE", state), 0);
            }
            // Who some people in a server are
            if (message.op === 8) {
                const { user_ids, query, limit } = message.d;
                if (user_ids) window.__askedWho = (window.__askedWho ?? 0) + 1;
                if (query) (window.__searched ??= []).push(query);
                if (!user_ids && !query) return;

                const members = (ready.not_loaded ?? []).filter(({ user, nick }) => user_ids ? user_ids.includes(user.id)
                    : [user.username, user.global_name, nick].some(name => name?.toLowerCase().startsWith(query))).slice(0, limit ?? 100);
                const presences = message.d.presences ? members.filter(({ made_up_status }) => made_up_status)
                    .map(({ user, made_up_status }) => ({ user: { id: user.id }, status: made_up_status, client_status: { desktop: made_up_status }, activities: [] })) : undefined;
                return setTimeout(() => this.event("GUILD_MEMBERS_CHUNK", { guild_id: [message.d.guild_id].flat()[0], members: structuredClone(members), presences, chunk_index: 0, chunk_count: 1, not_found: [] }), 0);
            }
            // The parts of a server's member list that are on screen
            if (message.op === 37) {
                for (const [guild_id, { channels }] of Object.entries(message.d.subscriptions ?? {})) {
                    const all = ready.guilds.find(({ id }) => id === guild_id)?.made_up_list;
                    const ranges = Object.values(channels ?? {}).flat();
                    if (!all || !ranges.length) continue;

                    const group = { id: "online", count: all.length };
                    const lines = [{ group }, ...all.map(member => ({ member: { ...member, presence: { user: { id: member.user.id }, status: member.made_up_status ?? "online", client_status: { desktop: member.made_up_status ?? "online" }, activities: [] } } }))];
                    const ops = ranges.map(range => ({ op: "SYNC", range, items: structuredClone(lines.slice(range[0], range[1] + 1)) }));
                    setTimeout(() => this.event("GUILD_MEMBER_LIST_UPDATE", { guild_id, id: "everyone", member_count: all.length, online_count: all.length, groups: [group], ops }), 50);
                }
                return;
            }
            if (message.op === 2) {
                current = this;
                setTimeout(() => this.event("READY", structuredClone(ready)), 0);
                setTimeout(() => this.event("READY_SUPPLEMENTAL", structuredClone(supplemental)), gap);
            }
        }
        close(code = 1000) {
            if (this.readyState === 3) return;
            this.readyState = 3;
            setTimeout(() => this.tell("close", { code, wasClean: true, reason: "" }), 0);
        }
    }
    window.WebSocket = FakeSocket;

    window.__live = {
        /** What Discord tried to say over the connection */
        said,
        /** As if Discord's server said this */
        event: (type, data) => current.event(type, data),
        /** Every row and message that was on screen at any time since the page was loaded, and every title the window had */
        seen: new Set()
    };

    (function look() {
        if (document.title) window.__live.seen.add(document.title);
        for (const one of document.querySelectorAll('[data-list-item-id^="private-channels"], [data-list-item-id^="guildsnav___"], [data-list-item-id^="people___"], [id^="message-content-"]')) {
            const row = one.matches('[data-list-item-id^="people___"]') ? one.parentElement : one;
            if (row.getClientRects().length) window.__live.seen.add(row.textContent.trim());
        }
        requestAnimationFrame(look);
    })();

    navigator.sendBeacon = () => true;
    window.addEventListener("DOMContentLoaded", () => {
        window.postMessage({ type: "vencord:meta", meta: { EXTENSION_VERSION: "0", EXTENSION_BASE_URL: location.origin + "/__live/", RENDERER_CSS_URL: location.origin + "/__live/Vencord.css" } });
    });
})();
