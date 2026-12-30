// A made-up account, as Discord's server would send it: ten people, DMs with eight of them, one
// group, four servers and a few messages in each chat.
export const ME = "100000000000000001";
const id = n => "2000000000000000" + String(n).padStart(2, "0");
const dm = n => "3000000000000000" + String(n).padStart(2, "0");

const NAMES = ["Ada", "Ben", "Cleo", "Dan", "Eve", "Finn", "Gus", "Hana", "Ivy", "Jon"];
export const person = n => id(n);
export const dmOf = n => dm(n);

const user = (uid, name) => ({
    id: uid, username: name.toLowerCase() + "_x", global_name: name, discriminator: "0", avatar: null,
    avatar_decoration_data: null, bot: false, public_flags: 0, flags: 0, primary_guild: null, clan: null, collectibles: null, display_name_styles: null
});

// ---- the settings Discord keeps on its server, in its own format
const varint = n => { const out = []; let v = BigInt(n); do { let b = Number(v & 127n); v >>= 7n; if (v) b |= 128; out.push(b); } while (v); return out; };
const part = (field, bytes) => [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
const fixed64 = value => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(value)); return [...b]; };

/** Every "did you know" bubble already seen, and the servers in the folders given */
function settingsProto(folders) {
    const seen = part(4, part(1, Array(128).fill(255)));
    const guildFolders = part(14, folders.flatMap(({ ids, id: fid, name }) => part(1, [
        ...part(1, ids.flatMap(fixed64)),
        ...fid ? part(2, [8, ...varint(fid)]) : [],
        ...name ? part(3, part(1, [...Buffer.from(name)])) : []
    ])));
    return Buffer.from([...seen, ...guildFolders]).toString("base64");
}

export const serverOf = n => "4000000000000000" + String(n).padStart(2, "0");
/** What is in every server: a text channel and a voice channel */
export const textOf = n => "5000000000000000" + n + "0";
export const voiceOf = n => "5000000000000000" + n + "1";

/** A channel in a server. Type 0 is text, 2 voice and 4 a category */
export const room = (id, type, name, position, parent_id = null, more = {}) => ({
    id, type, name, position, parent_id, topic: null, nsfw: false, permission_overwrites: [], rate_limit_per_user: 0, last_message_id: null, flags: 0, version: "1",
    ...type === 2 ? { bitrate: 64000, user_limit: 0, rtc_region: null } : { icon_emoji: null, theme_color: null }, ...more
});

// ---- messages
const HOUR = 3_600_000;
/** The start of this hour, so times on screen stay the same through a run */
export const NOW = Math.floor(Date.now() / HOUR) * HOUR;

/** The id Discord gives something made at that moment */
export const idAt = (ms, n = 0) => String(((BigInt(ms) - 1420070400000n) << 22n) + BigInt(n));

/** One message, the way Discord's server sends it */
export const message = (channel, author, content, at, more = {}) => ({
    id: idAt(at), channel_id: channel, author, content, timestamp: new Date(at).toISOString(), edited_timestamp: null, tts: false, mention_everyone: false,
    mentions: [], mention_roles: [], attachments: [], embeds: [], pinned: false, type: 0, flags: 0, components: [], ...more
});

/** What was said in a chat: a few lines yesterday and a few this morning */
function talk(channel, other, me, end) {
    const lines = [[other, "are you around later?", -26 * HOUR], [me, "yes, after six", -26 * HOUR + 60_000], [other, "great", -26 * HOUR + 120_000], [other, "bring the red one", -26 * HOUR + 150_000], [me, "found it", -40 * 60_000], [other, "see you soon", 0]];
    return lines.map(([who, text, off]) => message(channel, who, text, end + off));
}

export function world({ dms = 8, unread = [], relationships, guilds = 4, folders, messages = {} } = {}) {
    const people = NAMES.map((name, i) => user(id(i), name));
    const me = {
        ...user(ME, "Me"), verified: true, mfa_enabled: true, phone: null, premium: false, premium_type: 0, email: "me@example.invalid", bio: "", pronouns: "",
        accent_color: null, banner: null, banner_color: null, nsfw_allowed: true, purchased_flags: 0, desktop: true, mobile: false, age_verification_status: 3, has_bounced_email: false, global_name: "Me"
    };
    const plain = user(ME, "Me");
    const said = {};
    for (let n = 0; n < dms; n++) said[dm(n)] = talk(dm(n), people[n], plain, NOW - (n + 1) * 2 * HOUR);
    said[dm(90)] = talk(dm(90), people[1], plain, NOW - 50 * HOUR);
    for (let n = 0; n < guilds; n++) said[textOf(n)] = talk(textOf(n), people[0], plain, NOW - (n + 60) * HOUR);
    Object.assign(said, messages);
    const last = channel => said[channel]?.at(-1)?.id ?? null;

    const private_channels = Array.from({ length: dms }, (_, n) => ({
        id: dm(n), type: 1, last_message_id: last(dm(n)), recipient_ids: [id(n)], flags: 0, is_spam: false, safety_warnings: [], last_pin_timestamp: null
    }));
    private_channels.push({
        id: dm(90), type: 3, last_message_id: last(dm(90)), recipient_ids: [id(0), id(1), id(2)], flags: 0, name: "Group", icon: null, owner_id: ME,
        safety_warnings: [], last_pin_timestamp: null, nicks: []
    });

    const everyone = gid => ({ id: gid, name: "@everyone", permissions: "2222085186637377", position: 0, color: 0, colors: { primary_color: 0, secondary_color: null, tertiary_color: null }, hoist: false, managed: false, mentionable: false, icon: null, unicode_emoji: null, flags: 0, version: "1" });
    const servers = Array.from({ length: guilds }, (_, n) => {
        const gid = serverOf(n);
        return {
            id: gid, data_mode: "full", version: "1", joined_at: "2024-01-01T00:00:00+00:00", large: false, lazy: true, member_count: 3, premium_subscription_count: 0,
            properties: {
                id: gid, name: "Server " + (n + 1), icon: null, splash: null, banner: null, home_header: null, description: null, owner_id: id(0), application_id: null, afk_channel_id: null, afk_timeout: 300,
                system_channel_id: null, system_channel_flags: 0, widget_enabled: false, widget_channel_id: null, verification_level: 0, default_message_notifications: 0, explicit_content_filter: 0, mfa_level: 0,
                max_presences: null, max_members: 500000, max_stage_video_channel_users: 50, max_video_channel_users: 25, vanity_url_code: null, premium_tier: 0, premium_progress_bar_enabled: false, premium_features: null,
                preferred_locale: "en-US", rules_channel_id: null, public_updates_channel_id: null, safety_alerts_channel_id: null, hub_type: null, nsfw: false, nsfw_level: 0, features: [], discovery_splash: null,
                latest_onboarding_question_id: null, incidents_data: null, clan: null, profile: null, region: "us-east", moderator_reporting: null, owner_configured_content_level: 0
            },
            roles: [everyone(gid)], emojis: [], stickers: [], threads: [], stage_instances: [], guild_scheduled_events: [], experiments: null, soundboard_sounds: [],
            channels: [
                room(textOf(n), 0, "general", 0, null, { last_message_id: last(textOf(n)) }),
                room(voiceOf(n), 2, "Voice", 1)
            ]
        };
    });
    const member = uid => ({ user_id: uid, roles: [], nick: null, joined_at: "2024-01-01T00:00:00+00:00", premium_since: null, pending: false, mute: false, deaf: false, communication_disabled_until: null, avatar: null, flags: 0, banner: null, bio: "" });

    return {
        messages: said,
        ready: {
            v: 9, _trace: ["[\"made-up\",{\"micros\":0}]"], user: me, users: [user(ME, "Me"), ...people], session_id: "made-up-session", session_type: "normal", static_client_session_id: "7c1f5b52-0000-4000-8000-000000000001",
            auth_session_id_hash: "bWFkZS11cA==", resume_gateway_url: "wss://gateway-made-up.discord.gg", analytics_token: "made-up", api_code_version: 1, country_code: "US",
            guilds: servers, merged_members: servers.map(() => [member(ME), member(id(0))]), private_channels,
            relationships: relationships ?? [
                { id: id(0), type: 1, nickname: null, since: "2024-02-01T00:00:00+00:00" },
                { id: id(1), type: 1, nickname: "Benny", since: "2024-03-01T00:00:00+00:00" },
                { id: id(2), type: 1, nickname: null, since: "2024-04-01T00:00:00+00:00" },
                { id: id(3), type: 1, nickname: null, since: "2024-05-01T00:00:00+00:00" },
                { id: id(4), type: 3, nickname: null, since: "2026-12-01T00:00:00+00:00", is_spam_request: false },
                { id: id(5), type: 4, nickname: null, since: "2026-12-02T00:00:00+00:00" },
                { id: id(6), type: 2, nickname: null, since: null }
            ],
            game_relationships: [], friend_suggestion_count: 0,
            read_state: {
                version: 1, partial: false,
                entries: private_channels.map(({ id: cid, last_message_id }) => {
                    const n = unread.includes(cid) ? 2 : 0;
                    return { id: cid, last_message_id: n ? "1200000000000000000" : last_message_id, mention_count: n, last_pin_timestamp: "1970-01-01T00:00:00+00:00", flags: 0, last_viewed: 0, read_state_type: 0 };
                })
            },
            user_guild_settings: { version: 1, partial: false, entries: [] },
            user_settings_proto: settingsProto(folders ?? servers.map(({ id: gid }) => ({ ids: [gid] }))), sessions: [{ session_id: "made-up-session", status: "online", client_info: { client: "web", os: "windows", version: 0 }, activities: [], active: true }],
            connected_accounts: [], pending_payments: [], experiments: [], guild_experiments: [], guild_join_requests: [], tutorial: null, consents: { personalization: { consented: false } },
            notification_settings: { flags: 0 }, auth: { authenticator_types: [] }, broadcaster_user_ids: [], explicit_content_scan_version: 0, linked_users: []
        },
        supplemental: {
            guilds: servers.map(({ id: gid }) => ({ id: gid, voice_states: [], activity_instances: [] })),
            merged_members: servers.map(() => []),
            merged_presences: { guilds: servers.map(() => []), friends: [{ user_id: id(0), status: "online", client_status: { desktop: "online" }, activities: [], processed_at_timestamp: 0 }, { user_id: id(1), status: "idle", client_status: { desktop: "idle" }, activities: [], processed_at_timestamp: 0 }] },
            lazy_private_channels: [], disclose: [], game_invites: []
        }
    };
}
