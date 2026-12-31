/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, Message, User } from "@vencord/discord-types";
import { ChannelStore } from "@webpack/common";

import { early } from "../_shared/atLoad";
import { PencilIcon, PhoneIcon, TrashIcon } from "../_shared/icons";
import { entry, onMessages, place, undoable } from "../_shared/menu";
import { plural } from "../_shared/words";
import { AddedPanel } from "./AddedPanel";
import { openAddCall, openEditCall } from "./CallModal";
import { settings } from "./settings";
import { calls, FakeCall, problem, start, stop } from "./store";

const removal = (id: string, label: string, gone: FakeCall[]) => undoable(id, label, TrashIcon, () => calls.remove(...gone), true);

/** Calls are only between people: in DMs and groups */
const hasCalls = (channelId: string) => {
    const channel: any = ChannelStore.getChannel(channelId);
    return !!channel && !channel.guild_id;
};

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message?: Message; }) => {
    if (!message?.id) return;

    const channelId = message.channel_id;
    const one = calls.find(channelId, message.id);
    if (one) {
        place(children, 54, entry("vc-cfc-edit", "Edit Fake Call", PencilIcon, () => openEditCall(one)));
        place(children, 55, removal("vc-cfc-remove", "Remove Fake Call", [one]));
    } else if (hasCalls(channelId)) {
        place(children, 50, entry("vc-cfc-add", "Add Fake Call", PhoneIcon, () => openAddCall({
            channelId,
            startedAt: +new Date(message.timestamp as any) + 60_000,
            by: message.id
        })));
    }
};

function entries(children: any[], channelId?: string | null) {
    if (!channelId || !hasCalls(channelId)) return;

    place(children, 50, entry("vc-cfc-channel-add", "Add Fake Call", PhoneIcon, () => openAddCall({ channelId })));

    const here = calls.inChat(channelId);
    if (here.length) place(children, 55, removal("vc-cfc-channel-clear", `Remove ${plural(here.length, "Fake Call")}`, here));
}

const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => entries(children, channel?.id);

const userCtx: NavContextMenuPatchCallback = (children, { channel, user }: { channel?: Channel; user?: User; }) =>
    entries(children, channel?.id ?? (user && ChannelStore.getDMFromUserId(user.id)));

migratePluginSettings("FakeCalls", "CustomPluginFakeCalls");

export default definePlugin({
    name: "FakeCalls",
    description: "Add calls that never happened",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    // A chat has to be right before Discord draws it, not a moment after
    get startAt() { return early("FakeCalls"); },

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** The list, for the Messages page of Reqord Settings */
    hubList: { label: "Fake calls", Panel: AddedPanel },

    /** How many there are, for Reqord Settings */
    hubStatus: calls.count,

    contextMenus: {
        ...onMessages(messageCtx),
        "channel-context": channelCtx,
        "gdm-context": channelCtx,
        "user-context": userCtx
    },

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: calls.reload,

    start,
    stop
});
