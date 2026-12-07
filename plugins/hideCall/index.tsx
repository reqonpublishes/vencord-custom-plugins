/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { Menu } from "@webpack/common";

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
        description: "Hide the call you are in. Right-click a DM or channel and choose Hide Current Call to switch it.",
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
    const on = settings.store.hiding;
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
    keepPlace(apply);
}

const entry: NavContextMenuPatchCallback = children => {
    children.push(
        <Menu.MenuItem
            id="vc-hide-call"
            key="vc-hide-call"
            label={settings.store.hiding ? "Show Current Call" : "Hide Current Call"}
            action={flip}
        />
    );
};

let running = false;

export default definePlugin({
    name: "HideCall",
    description: "Hide the call you are in, for screenshots. Right-click a DM or channel: Hide Current Call.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** One line for Reqord Settings: whether the call is hidden right now */
    hubSummary: () => settings.store.hiding ? "Call hidden" : "",

    /** For Reqord's quick toggles */
    hubHiding: () => !!settings.store.hiding,
    hubSetHiding: (next: boolean) => {
        settings.store.hiding = next;
        keepPlace(apply);
    },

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
        return running && hiding;
    },

    contextMenus: {
        "channel-context": entry,
        "gdm-context": entry,
        "user-context": entry,
        "rtc-channel": entry
    },

    start() {
        running = true;
        apply();
    },

    stop() {
        running = false;
        document.getElementById(STYLE_ID)?.remove();
        observer?.disconnect();
        observer = null;
        unmarkLabels();
    }
});
