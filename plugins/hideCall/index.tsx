/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { ChannelStore, Menu, SelectedChannelStore, useEffect, useReducer } from "@webpack/common";

/**
 * Hide the call you are in, so a screenshot does not show it.
 *
 * Only what is on screen changes: the call keeps going, and nothing is sent to Discord.
 *
 * A DM shows its call box whenever someone is in the call, and while it does, the bar with the
 * name and the search is drawn inside it. So rather than covering the box, the DM is told there
 * is no call to show: Discord then draws it exactly as it does without one, its own bar and all.
 * The "Voice Connected" panel in the corner, with the call timer, is hidden too.
 */

const STYLE_ID = "vc-hide-call";
const MARK = "data-vc-hide-call";

const CSS = `
[${MARK}] { display: none !important; }
`;

/**
 * The whole box around something, up to where the rest of the screen starts. The timer and
 * Voice Connected sit in a panel of their own - hiding only the inside would leave an empty
 * space where it was.
 */
function outerBox(el: Element, stop: (parent: Element) => boolean) {
    let box = el;
    while (box.parentElement && !stop(box.parentElement)) box = box.parentElement;
    return box;
}

function markBoxes() {
    // Voice Connected and the timer: the whole panel, up to the corner holding your name
    for (const status of document.querySelectorAll('[class*="rtcConnectionStatus_"]')) {
        outerBox(status, parent => /panels_/.test(String(parent.className)) || !!parent.querySelector('[class*="avatarWrapper_"]'))
            .setAttribute(MARK, "");
    }
}

/** The words Discord puts beside a name while you are in a call with them */
const IN_CALL = /^(in a call|in call|in voice|ongoing call)$/i;

const settings = definePluginSettings({
    hiding: {
        type: OptionType.BOOLEAN,
        description: "Hide the call you are in. Right-click the DM, group or person you are calling and choose Hide Current Call.",
        default: false,
        onChange: () => apply()
    }
});

let observer: MutationObserver | null = null;
let queued = false;

/** Mark each "In a call" label, with the icon beside it, so the style hides it */
function markLabels() {
    queued = false;
    markBoxes();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!IN_CALL.test(node.nodeValue?.trim() ?? "")) continue;

        // the label and its phone icon sit together; hide the smallest box holding both
        let box = node.parentElement;
        while (box && box.parentElement && !box.querySelector("svg") && box.parentElement.childElementCount <= 3) box = box.parentElement;
        box?.setAttribute(MARK, "");
    }
}

function unmarkLabels() {
    for (const el of document.querySelectorAll(`[${MARK}]`)) el.removeAttribute(MARK);
}

function apply() {
    const on = settings.store.hiding && !peeking;
    let style = document.getElementById(STYLE_ID);

    if (!on) {
        style?.remove();
        observer?.disconnect();
        observer = null;
        unmarkLabels();
        return;
    }

    if (!style) {
        style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    markLabels();
    observer ??= new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(markLabels);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

/**
 * Keep the chat on the message you were reading. Hiding or showing the call makes the chat
 * taller or shorter, and Discord answers that by jumping it - so the message at the top of
 * what you see is noted first and put back where it was, for a moment after.
 */
function keepPlace(change: () => void) {
    const list = document.querySelector('[data-list-id="chat-messages"]');
    const scroller = list?.closest('[class*="scroller"]') as HTMLElement | null;
    if (!list || !scroller) return change();

    const top = scroller.getBoundingClientRect().top;
    const anchor = [...list.querySelectorAll<HTMLElement>('li[id^="chat-messages-"]')]
        .find(row => row.getBoundingClientRect().bottom > top);
    if (!anchor) return change();

    const id = anchor.id;
    const offset = anchor.getBoundingClientRect().top - top;
    change();

    const until = performance.now() + 600;
    const put = () => {
        const row = document.getElementById(id);
        const box = row?.closest('[class*="scroller"]') as HTMLElement | null;
        if (row && box) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - offset;
        if (performance.now() < until) requestAnimationFrame(put);
    };
    requestAnimationFrame(put);
}

function flip() {
    settings.store.hiding = !settings.store.hiding;
    // a choice made here ends showing it for the moment
    peeking = false;
    redrawAll();
    keepPlace(apply);
}

/**
 * Showing the call for the moment, from Reqord's switch on your account: the call stays set to
 * hidden, and goes back out of sight when the switch does, or when a screen share starts.
 */
let peeking = false;
const redraws = new Set<() => void>();
const redrawAll = () => redraws.forEach(redraw => redraw());

function peek(next: boolean) {
    if (!running || next === peeking) return;
    peeking = next;
    redrawAll();
    keepPlace(apply);
}

const EYE = "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z";
const EYE_OFF = "M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.78 10.02 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z";

const icon = (d: string) => ({ height = 24, width = 24, className }: { height?: number | string; width?: number | string; className?: string; }) => (
    <svg className={className} height={height} width={width} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" d={d} />
    </svg>
);
const EyeIcon = icon(EYE);
const EyeOffIcon = icon(EYE_OFF);

/**
 * Whether what was right-clicked is the call you are in: the DM, group or voice channel, or
 * the person you are in a DM call with. Anywhere else there is no call there to hide, so the
 * entry is left out rather than sitting on every DM.
 */
function isCurrentCall(props: any) {
    const call = SelectedChannelStore.getVoiceChannelId();
    if (!call) return false;
    if (props?.channel?.id === call) return true;
    const userId = props?.user?.id;
    return !!userId && ChannelStore.getDMFromUserId(userId) === call;
}

function item() {
    const hidden = settings.store.hiding;
    const Icon = hidden ? EyeIcon : EyeOffIcon;
    return (
        <Menu.MenuItem
            id="vc-hide-call"
            key="vc-hide-call"
            label={hidden ? "Show Current Call" : "Hide Current Call"}
            icon={Icon}
            action={flip}
        />
    );
}

const onChat: NavContextMenuPatchCallback = (children, props) => {
    if (isCurrentCall(props)) children.push(item());
};

/** The Voice Connected panel is only there in a call, so it always has the entry */
const onPanel: NavContextMenuPatchCallback = children => {
    if (SelectedChannelStore.getVoiceChannelId()) children.push(item());
};

let running = false;

export default definePlugin({
    name: "HideCall",
    description: "Hide the call you are in, for screenshots. Right-click the DM or person you are calling: Hide Current Call.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** One line for Reqord Settings: whether the call is hidden right now */
    hubSummary: () => settings.store.hiding ? "Call hidden" : "",

    /** For Reqord's switch on your account */
    hubShowing: () => peeking,
    hubShow: (next: boolean) => peek(next),

    patches: [
        {
            // Whether a DM shows its call box. Asked as a hook, so switching redraws it at once.
            find: '"Missing channel in Channel.renderCall"',
            replacement: {
                match: /showCall:(!\i&&\i),isStageUnifiedCall:/,
                replace: "showCall:$self.useHidden()?!1:$1,isStageUnifiedCall:"
            }
        }
    ],

    /** Whether the call is being hidden right now, for the DM deciding to show its call box */
    useHidden() {
        const { hiding } = settings.use(["hiding"]);
        const [, redraw] = useReducer((n: number) => n + 1, 0);
        useEffect(() => {
            redraws.add(redraw);
            return () => void redraws.delete(redraw);
        }, []);
        return running && hiding && !peeking;
    },

    contextMenus: {
        "channel-context": onChat,
        "gdm-context": onChat,
        "user-context": onChat,
        "rtc-channel": onPanel
    },

    start() {
        running = true;
        peeking = false;
        apply();
    },

    stop() {
        running = false;
        peeking = false;
        redrawAll();
        document.getElementById(STYLE_ID)?.remove();
        observer?.disconnect();
        observer = null;
        unmarkLabels();
    }
});
