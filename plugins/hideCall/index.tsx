/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import definePlugin from "@utils/types";
import { Channel, User } from "@vencord/discord-types";
import { ChannelStore, Menu, SelectedChannelStore } from "@webpack/common";

import { early } from "../_shared/atLoad";
import { listen } from "../_shared/events";
import { EyeIcon, PhoneOffIcon } from "../_shared/icons";
import { isTail, menusShow, place, undoable } from "../_shared/menu";
import { changed, Part, problemOf, takePart } from "../_shared/shown";
import { redraw } from "../_shared/stores";
import { useRedraw } from "../_shared/ui";

/**
 * Hides the call you are in, so that nobody can tell from a picture of your screen: the call at the
 * top of its chat, Voice Connected, the video that floats over other chats, "In a call" next to
 * whoever is in it, and the line in the chat that says it started.
 *
 * Only what is on screen changes. The call goes on, and nothing is sent to Discord.
 */

// Discord takes this off the page as it loads
const { sessionStorage } = window;
const KEY = "vc-hide-call";

/** The channel of the call that is hidden. Kept through a restart, which takes you out of the call and back in */
let hidden = sessionStorage.getItem(KEY);
/** In sight for now, by Show Hidden */
let showing = false;
let running = false;

const callNow = () => SelectedChannelStore.getVoiceChannelId();
/** Whether the call you are in was hidden */
const isHidden = () => !!hidden && hidden === callNow();
/** Whether this is that call, and out of sight right now */
const isAway = (channelId = callNow()) => running && !showing && isHidden() && channelId === hidden;

const listeners = new Set<() => void>();
const onChange = (run: () => void) => (listeners.add(run), () => void listeners.delete(run));

function draw() {
    for (const run of listeners) run();
    redraw("VoiceStateStore", "CallStore", "PictureInPictureStore");
    changed();
}

/** Hands back how to undo it */
function hide(channelId: string | null) {
    const before = hidden;
    hidden = channelId;
    if (hidden) sessionStorage.setItem(KEY, hidden);
    else sessionStorage.removeItem(KEY);

    keepPlace(draw);
    return () => void hide(before);
}

/** The chat gets taller or shorter with the call, and Discord makes it jump. So the message at its top is put back where it was */
function keepPlace(change: () => void) {
    const scrollerOf = (row: Element) => row.closest('[class*="scroller"]')!;
    const topOf = (row: Element) => row.getBoundingClientRect().top - scrollerOf(row).getBoundingClientRect().top;

    const first = [...document.querySelectorAll('li[id^="chat-messages-"]')].find(row => topOf(row) + row.clientHeight > 0);
    if (!first) return change();

    const before = topOf(first);
    const { scrollTop, scrollHeight, clientHeight } = scrollerOf(first);
    change();
    // At the end of the chat Discord keeps you there by itself
    if (scrollHeight - scrollTop - clientHeight < 8) return;

    // It takes Discord a moment, and it draws the chat anew
    const until = performance.now() + 600;
    (function put() {
        const row = document.getElementById(first.id);
        if (row) scrollerOf(row).scrollTop += topOf(row) - before;
        if (performance.now() < until) requestAnimationFrame(put);
    })();
}

/** A message that says somebody started a call */
const CALL = 3;

/** While it goes on that gives it away. Once it is over it only says how long it was */
const part: Part = {
    plugin: "HideCall",
    hides: ({ type, call }, channelId) => type === CALL && !call?.endedTimestamp && isAway(channelId)
};

const item = () => isHidden()
    ? undoable("vc-hide-call", "Unhide Call", EyeIcon, () => hide(null))
    : undoable("vc-hide-call", "Hide Call", PhoneOffIcon, () => hide(callNow()!));

/** Only on the call you are in: its DM, group or voice channel, or the person you are calling */
const onChat: NavContextMenuPatchCallback = (children, { channel, user }: { channel?: Channel; user?: User; }) => {
    const call = callNow();
    if (call && (channel?.id === call || (user && ChannelStore.getDMFromUserId(user.id) === call))) place(children, 22, item());
};

/** The menu on Voice Connected is about nothing but the call, so there it is not under Hide Options */
const onPanel: NavContextMenuPatchCallback = children => {
    if (!callNow() || !menusShow()) return;

    const at = children.findIndex(isTail);
    children.splice(at === -1 ? children.length : at, 0, <Menu.MenuGroup key="vc-hide-call">{item()}</Menu.MenuGroup>);
};

let stops: (() => void)[] = [];

export default definePlugin({
    name: "HideCall",
    description: "Hide the call you are in",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    // Before Discord draws anything, or the call would be there for a moment after a restart
    get startAt() { return early("HideCall"); },

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: () => problemOf(part),

    hubStatus: () => isHidden() ? "Hidden" : "",

    /** For Show Hidden: whether it is showing what it hides for now, and a way to switch */
    hubShowing: () => showing,
    hubShow(next: boolean) {
        if (next === showing) return;
        showing = next;
        keepPlace(draw);
    },

    patches: [
        {
            // Which call somebody is in, for every place that says so next to their name
            find: "Object.freeze({voiceState:void 0,voiceChannel:void 0})",
            replacement: {
                match: /\(\{voiceState:\i,voiceChannel:(\i)\},\i\)(?=\?\i:\{voiceState:)/,
                replace: "$&||$1&&$self.isAway($1.id)"
            }
        },
        {
            // The call at the top of a chat
            find: '"Missing channel in Channel.renderCall"',
            replacement: {
                match: /(channel:(\i),channelName:.{0,500}?showCall:)(?=!\i&&\i,)/,
                replace: "$1!!$self.useShown($2)&&"
            }
        },
        {
            // Voice Connected
            find: '("RTCConnectionMenu",',
            replacement: {
                match: /\(0,\i\.\i\)\(\[(\i\.\i)\],\(\)=>\1\.getChannel\((\i)\),\[\2\]\)(?=,\{noiseCancellationSupported:)/,
                replace: "$self.useShown($&)"
            }
        },
        {
            // The video that floats over other chats
            find: '"ConjureAppPictureInPictures"',
            replacement: {
                match: /(selectedPIPWindow:)(\i,pipWindows:)(?=0===\i\.length\?)/,
                replace: "$1$self.isAway()?null:$2$self.isAway()||"
            }
        },
        {
            // How long it has been going, in the DM list
            find: /getVoiceChannelId\(\)===(\i)\.id&&\i\.\i\.isCallActive\(\1\.id\)\?/,
            replacement: {
                match: /getVoiceChannelId\(\)===(\i)\.id&&/,
                replace: "$&!$self.isAway($1.id)&&"
            }
        }
    ],

    isAway,

    /** A channel, or none while the call in it is out of sight */
    useShown(channel?: Channel) {
        useRedraw(onChange);
        return isAway(channel?.id) ? null : channel;
    },

    contextMenus: {
        "channel-context": onChat,
        "gdm-context": onChat,
        "user-context": onChat,
        "rtc-channel": onPanel
    },

    start() {
        running = true;
        stops = [
            takePart(part),
            // Only that call was hidden, not the next one
            listen("VOICE_CHANNEL_SELECT", ({ channelId }) => {
                if (hidden && hidden !== channelId) hide(null);
            })
        ];
        draw();
    },

    stop() {
        running = false;
        showing = false;
        for (const stop of stops) stop();
        draw();
    }
});
