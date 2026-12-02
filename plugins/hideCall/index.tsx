/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { showToast } from "@webpack/common";

/**
 * Hide the call you are in, so a screenshot does not show it.
 *
 * Only what is on screen changes: the call keeps going, and nothing is sent to Discord. Hidden
 * are the call above the chat, the "Voice Connected" panel in the corner, and every "In a call"
 * beside a name.
 */

const STYLE_ID = "vc-hide-call";
const MARK = "data-vc-hide-call";

const CSS = `
[class*="callContainer_"] { display: none !important; }
section[class*="panels_"] > div:has([class*="rtcConnectionStatus_"]) { display: none !important; }
[${MARK}] { display: none !important; }
`;

/** The words Discord puts beside a name while you are in a call with them */
const IN_CALL = /^(in a call|in call|in voice|ongoing call)$/i;

const settings = definePluginSettings({
    hiding: {
        type: OptionType.BOOLEAN,
        description: "Hide the call you are in. Ctrl+Shift+H switches this on and off.",
        default: false,
        onChange: () => apply()
    }
});

let observer: MutationObserver | null = null;
let queued = false;

/** Mark each "In a call" label, with the icon beside it, so the style hides it */
function markLabels() {
    queued = false;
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

function onKey(e: KeyboardEvent) {
    if (!(e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "h")) return;
    e.preventDefault();
    settings.store.hiding = !settings.store.hiding;
    apply();
    showToast({ text: settings.store.hiding ? "Call hidden" : "Call shown", variant: "default" });
}

export default definePlugin({
    name: "HideCall",
    description: "Hide the call you are in, for screenshots. Ctrl+Shift+H switches it on and off.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    start() {
        document.addEventListener("keydown", onKey, true);
        apply();
    },

    stop() {
        document.removeEventListener("keydown", onKey, true);
        document.getElementById(STYLE_ID)?.remove();
        observer?.disconnect();
        observer = null;
        unmarkLabels();
    }
});
