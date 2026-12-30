/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, Message } from "@vencord/discord-types";

import { early } from "../_shared/atLoad";
import { hoverButton, startCtrlTracking, stopCtrlTracking } from "../_shared/hoverButton";
import { ChatAddIcon, PencilIcon, ReplyIcon, TrashIcon } from "../_shared/icons";
import { showsAt } from "../_shared/made/list";
import { entry, place, undoable } from "../_shared/menu";
import { seenIn } from "../_shared/shown";
import { About } from "../_shared/ui";
import { plural, tally } from "../_shared/words";
import { AddedPanel } from "./AddedPanel";
import { startActions, stopActions } from "./discordActions";
import { openForward } from "./ForwardModal";
import { openAddMessage, openEditMessage } from "./MessageModal";
import { settings } from "./settings";
import { FakeMessage, messages } from "./store";

const shownAt = (message: Message) => +new Date(message.timestamp as any);

/**
 * One to go just after this message: a minute later, or halfway to the next one when that comes
 * sooner. So it lands right under the one it was added from, and the time is right as it is.
 */
function addAfter(message: Message, reply = false) {
    const channelId = message.channel_id;
    const at = shownAt(message);
    const next = seenIn(channelId).find(other => shownAt(other) > at);
    const gap = next ? shownAt(next) - at : Infinity;

    openAddMessage({
        channelId,
        authorId: message.author?.id,
        sentAt: at + Math.min(60_000, Math.max(1_000, Math.floor(gap / 2))),
        from: message,
        reply
    });
}

const removal = (id: string, label: string, gone: FakeMessage[]) => undoable(id, label, TrashIcon, () => messages.remove(...gone), true);

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message?: Message; }) => {
    if (!message?.id || !settings.store.messageMenu) return;

    const one = messages.find(message.channel_id, message.id);
    if (one) {
        place(children, 44, entry("vc-cfm-edit", "Edit Fake Message", PencilIcon, () => openEditMessage(one)));
        place(children, 45, removal("vc-cfm-remove", "Remove Fake Message", [one]));
    } else {
        place(children, 40, entry("vc-cfm-add", "Add Fake Message", ChatAddIcon, () => addAfter(message)));
    }

    // To a real one or a fake one. Discord's own Reply really sends it
    place(children, 41, entry("vc-cfm-reply", "Fake Reply", ReplyIcon, () => addAfter(message, true)));
};

const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    if (!channel?.id || !settings.store.channelMenu) return;

    const channelId = channel.id;
    place(children, 40, entry("vc-cfm-channel-add", "Add Fake Message", ChatAddIcon, () => openAddMessage({ channelId })));

    const here = messages.inChat(channelId);
    if (here.length) place(children, 45, removal("vc-cfm-channel-clear", `Remove ${plural(here.length, "Fake Message")}`, here));
};

migratePluginSettings("FakeMessages", "CustomPluginFakeMessages");

export default definePlugin({
    name: "FakeMessages",
    description: "Add messages nobody sent.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    // A chat has to be right before Discord draws it, not a moment after
    get startAt() { return early("FakeMessages"); },

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: messages.problem,

    /** The list, for the Messages page of Reqord Settings */
    hubList: { label: "Fake messages", count: messages.count, Panel: AddedPanel },

    /** One line for Reqord Settings: how many there are */
    hubSummary: () => tally({ "fake message": messages.count() }),

    settingsAboutComponent: () => (
        <About
            icon={ChatAddIcon}
            title="Add messages nobody sent"
            steps={[
                <>Right-click a message, a DM or a channel, open <strong>Fake Options</strong> and choose <strong>Add Fake Message</strong>. Holding Ctrl over a message shows a button for it too.</>,
                <>Right-click a message and choose <strong>Fake Reply</strong> for a reply to it, with the line above showing what it answers.</>,
                <>Right-click a fake message for <strong>Edit Fake Message</strong> and <strong>Remove Fake Message</strong>.</>,
                <>Discord's own Edit, Delete and Forward work on it too. A reply to it is sent as a normal message.</>
            ]}
        />
    ),

    patches: [{
        // Discord's window for forwarding a message, however it is opened
        find: /let \i="forward-modal";/,
        noWarn: true,
        replacement: {
            match: /(\i:function\((\i)\)\{)(?=let\{message:\i,source:\i,initialSelectedDestinations:)/,
            replace: "$1if($self.forward($2))return;"
        }
    }],

    // Only that one window needs it, and it is found again when Discord loads next
    patchesLive: () => true,

    /** Forward a fake message without Discord's server, which has no such message. False for any other */
    forward({ message }: { message: Message; }) {
        const { channel_id: channelId, id: messageId } = message ?? {};
        const found = messages.find(channelId, messageId);
        if (!found) return false;

        const one = messages.shown(found);
        const { content, files, sentAt } = one.forward ?? { ...one, sentAt: showsAt(one, one.sentAt) };
        openForward({ channelId, messageId, content, sentAt, files });
        return true;
    },

    contextMenus: {
        "message": messageCtx,
        "channel-context": channelCtx,
        "gdm-context": channelCtx,
        "thread-context": channelCtx,
        "user-context": channelCtx
    },

    messagePopoverButton: hoverButton(settings, ChatAddIcon, message => ({ label: "Add Fake Message", icon: ChatAddIcon, onClick: () => addAfter(message) })),

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: messages.reload,

    start() {
        startCtrlTracking("FakeMessages");
        startActions();
        return messages.start();
    },

    stop() {
        stopCtrlTracking("FakeMessages");
        stopActions();
        messages.stop();
    }
});
