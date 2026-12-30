/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { findGroupChildrenByChildId, NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, Message } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, Menu, MessageStore, React } from "@webpack/common";

import { choices } from "../_shared/choices";
import { ctrlGated, startCtrlTracking, stopCtrlTracking } from "../_shared/ctrlGate";
import { whenGuarded } from "../_shared/guard";
import { ChatAddIcon, PencilIcon, ReplyIcon, TrashIcon } from "../_shared/icons";
import { place } from "../_shared/menu";
import { watchSearches } from "../_shared/searchWatch";
import { hidesButtons } from "../_shared/share";
import { About } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { AddedPanel } from "./AddedPanel";
import { openAddMessage } from "./AddMessageModal";
import { editFake, startNative, stopNative } from "./discordActions";
import { openForward } from "./ForwardModal";
import { settings } from "./settings";
import {
    addMessage,
    asRecord,
    clearChannel,
    countIn,
    getFake,
    interceptor,
    invalidate,
    isFake,
    isRunning,
    load,
    problem,
    removeMessage,
    setRunning,
    showLoaded,
    takeAllOffScreen,
    total
} from "./store";

let interceptorRegistered = false;

/**
 * A new fake message to go just after this one: the same person, a minute later - or halfway to
 * the next message when that comes sooner, so it lands right under the one it was added from
 * and the time never needs changing.
 */
function addAfter(message: Message, reply = false) {
    const channelId = message.channel_id;
    const at = new Date(message.timestamp as any).getTime();
    const shown: Message[] = (MessageStore.getMessages(channelId) as any)?.toArray?.() ?? [];
    const next = shown.find(other => new Date(other.timestamp as any).getTime() > at);
    const gap = next ? new Date(next.timestamp as any).getTime() - at : Infinity;

    openAddMessage({
        channelId,
        authorId: message.author?.id,
        sentAt: at + Math.min(60_000, Math.max(1_000, Math.floor(gap / 2))),
        replyTo: message,
        reply
    });
}

const hoverMode = (): string => choices.hover ?? settings.store.button ?? "ctrl";
const CtrlChatAddIcon = ctrlGated(ChatAddIcon);

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    if (!message || !settings.store.messageMenu) return;

    const channelId = message.channel_id;

    // A reply to this one - real or fake - that only you see. Discord's own Reply sends one.
    place(children, 41,
        <Menu.MenuItem
            id="vc-cfm-reply"
            key="vc-cfm-reply"
            label="Fake Reply"
            icon={ReplyIcon}
            leadingAccessory={{ type: "icon", icon: ReplyIcon }}
            action={() => addAfter(message, true)}
        />
    );

    // Taking one back is offered where it is: on the message itself, which is the only place
    // somebody looking at it would think to ask.
    if (isFake(channelId, message.id)) {
        // Editing one is Inspect Messages' job - it rewrites the text, the time and the
        // edited tag of any message, and these are messages like any other. But its own
        // entry only shows while Ctrl is held, which nobody guesses on a message they made
        // up themselves, so the way in is offered here in plain sight.
        place(children, 44,
            <Menu.MenuItem
                id="vc-cfm-edit"
                key="vc-cfm-edit"
                label="Edit Fake Message"
                icon={PencilIcon}
                leadingAccessory={{ type: "icon", icon: PencilIcon }}
                action={() => editFake(message)}
            />
        );

        // Discord's own Forward is right there in the same menu, and would send a request for
        // a message Discord has never heard of. It is taken over for these: the same entry,
        // in the same place, opening a forward that stays on this computer.
        const group = findGroupChildrenByChildId("forward", children);
        const at = group?.findIndex(item => item?.props?.id === "forward") ?? -1;
        if (group && at !== -1) {
            const live = MessageStore.getMessage(channelId, message.id) ?? message;
            // A forward has no text of its own - what it says is the message inside it, and
            // forwarding it on carries that, the way Discord's own does.
            const fake = getFake(channelId, message.id);
            const inner = fake?.forward;
            group[at] = React.cloneElement(group[at] as React.ReactElement<any>, {
                action: () => openForward({
                    channelId,
                    messageId: message.id,
                    content: live.content || inner?.content || "",
                    sentAt: inner && !live.content ? inner.sentAt : new Date(live.timestamp as any).getTime(),
                    files: (inner && !live.content ? inner.files : fake?.files) ?? undefined
                })
            });
        }

        place(children, 45,
            <Menu.MenuItem
                id="vc-cfm-remove"
                key="vc-cfm-remove"
                label="Remove Fake Message"
                color="danger"
                icon={TrashIcon}
                leadingAccessory={{ type: "icon", icon: TrashIcon }}
                action={() => {
                    const was = getFake(channelId, message.id);
                    removeMessage(channelId, message.id);
                    if (was) remember("Remove Fake Message", () => { const { id: _id, ...again } = was; addMessage(again); });
                }}
            />
        );
        return;
    }

    place(children, 40,
        <Menu.MenuItem
            id="vc-cfm-add"
            key="vc-cfm-add"
            label="Add Fake Message"
            icon={ChatAddIcon}
            leadingAccessory={{ type: "icon", icon: ChatAddIcon }}
            // Seeded from the message underneath: the same person, just after it. The window can
            // make it a reply to that message too.
            action={() => addAfter(message)}
        />
    );
};

const channelCtx: NavContextMenuPatchCallback = (children, props: { channel?: Channel; }) => {
    const channelId = props?.channel?.id;
    if (!channelId || !settings.store.channelMenu) return;

    place(children, 40,
        <Menu.MenuItem
            id="vc-cfm-channel-add"
            key="vc-cfm-channel-add"
            label="Add Fake Message"
            icon={ChatAddIcon}
            leadingAccessory={{ type: "icon", icon: ChatAddIcon }}
            action={() => openAddMessage({ channelId })}
        />
    );

    const held = countIn(channelId);
    if (!held) return;

    place(children, 45,
        <Menu.MenuItem
            id="vc-cfm-channel-clear"
            key="vc-cfm-channel-clear"
            label={held === 1 ? "Remove 1 Fake Message" : `Remove ${held} Fake Messages`}
            color="danger"
            icon={TrashIcon}
            leadingAccessory={{ type: "icon", icon: TrashIcon }}
            action={() => {
                const was = asRecord()[channelId] ?? [];
                clearChannel(channelId);
                remember("Remove Fake Messages", () => was.forEach(({ id: _id, ...again }) => addMessage(again)));
            }}
        />
    );
};

/** Whether the plugin is meant to be on. Checked after waiting, in case it was switched off meanwhile */
let alive = false;

migratePluginSettings("FakeMessages", "CustomPluginFakeMessages");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Goes up on every start, so one still waiting for the guard can tell it was overtaken */
let starts = 0;

export default definePlugin({
    name: "FakeMessages",
    description: "Add messages nobody sent.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** One line for Reqord Settings: how many there are */
    /** The list, for the Messages page of Reqord Settings */
    hubList: { label: "Fake", count: total, Panel: AddedPanel },

    hubSummary() {
        const n = total();
        return n ? plural(n, "fake message") : "";
    },

    settingsAboutComponent: () => (
        <About
            icon={ChatAddIcon}
            title="Add messages nobody sent"
            steps={[
                <>Right-click a message and choose <strong>Add Fake Message</strong>, or hold Ctrl over it and press its button, or right-click a DM or channel and choose <strong>Add Fake Message</strong>.</>,
                <>Right-click a message and choose <strong>Fake Reply</strong> for a reply to it, with the line above showing what it answers.</>,
                <>Right-click a fake message for <strong>Edit Fake Message</strong>, <strong>Forward</strong> and <strong>Remove Fake Message</strong>. Editing needs Inspect Messages on.</>,
                <>Discord's own Edit and Delete work on it too. A reply to it is sent as a normal message.</>
            ]}
        />
    ),

    contextMenus: {
        "message": messageCtx,
        "channel-context": channelCtx,
        "gdm-context": channelCtx,
        "thread-context": channelCtx,
        "user-context": (children, props: { channel?: Channel; }) => channelCtx(children, props)
    },

    /** Above a message while Ctrl is held, like Inspect and Hide Message: add one just after it */
    messagePopoverButton: {
        icon: ChatAddIcon,
        render(message: Message) {
            const mode = hoverMode();
            if (mode === "never" || !isRunning()) return null;

            return {
                label: "Add Fake Message",
                icon: mode === "ctrl" || hidesButtons() ? CtrlChatAddIcon : ChatAddIcon,
                message,
                channel: ChannelStore.getChannel(message.channel_id),
                onClick: () => addAfter(message)
            };
        }
    },

    /** Told by Cloud Sync that the saved copy was replaced, so the next start reads it again */
    dataChanged: invalidate,

    async start() {
        watchSearches();
        startCtrlTracking("FakeMessages");

        // Only the first start reads from disk. After that the list is already in memory,
        // and not waiting is what lets switching back on happen at once. A start that comes
        // while that first read is still going waits for the same read.
        alive = true;
        const reading = load();
        if (reading) {
            await reading;

            // Switched off again while the list was being read, so it stays off - and if
            // another start already finished in the meantime, there is nothing left to do.
            if (!alive || isRunning()) return;
        }
        setRunning(true);
        startNative();

        // Added once and left: Vencord has no way to take an interceptor back off, so a
        // second start would stack another copy and every page would be processed twice.
        if (!interceptorRegistered) {
            interceptorRegistered = true;
            FluxDispatcher.addInterceptor(interceptor);
        }

        // Whatever is already loaded was loaded before this started, so nothing has spliced
        // anything into it. Everything else gets them as its pages arrive.
        const mine = ++starts;
        whenGuarded(() => isRunning() && mine === starts, showLoaded);
    },

    stop() {
        alive = false;
        stopCtrlTracking("FakeMessages");
        // Off the screen, still on the list - stopping should leave the conversation as
        // Discord has it, and starting again should bring them back.
        setRunning(false);
        stopNative();
        takeAllOffScreen();
    }
});
