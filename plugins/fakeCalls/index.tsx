/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./shared.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Channel, Message, User } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, Menu, SelectedChannelStore } from "@webpack/common";

import { openAddCall } from "./AddCallModal";
import { PhoneAddIcon, TrashIcon } from "./icons";
import { startLive, stopLive } from "./live";
import { place } from "./menu";
import { whenGuarded } from "./guard";
import { settings } from "./settings";
import {
    addCall,
    callsIn,
    clearChannel,
    countIn,
    interceptor,
    invalidate,
    isFake,
    isRunning,
    load,
    problem,
    removeCall,
    setRunning,
    showLoaded,
    takeAllOffScreen,
    total
} from "./store";
import { About } from "./ui";
import { remember } from "./undo";

let interceptorRegistered = false;

/** A call only means something between people, so it is offered in DMs and group DMs */
const isPrivate = (channelId: string) => {
    const channel: any = ChannelStore.getChannel(channelId);
    return !!channel && !channel.guild_id;
};

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    if (!message || !settings.store.messageMenu) return;

    const channelId = message.channel_id;

    if (isFake(channelId, message.id)) {
        place(children, 55,
            <Menu.MenuItem
                id="vc-cfc-remove"
                key="vc-cfc-remove"
                label="Remove Fake Call"
                color="danger"
                icon={TrashIcon}
                leadingAccessory={{ type: "icon", icon: TrashIcon }}
                action={() => {
                    const was = callsIn(channelId).find(one => one.id === message.id);
                    removeCall(channelId, message.id);
                    if (was) remember("Remove Fake Call", () => { const { id: _id, ...again } = was; addCall(again); });
                }}
            />
        );
        return;
    }

    if (!isPrivate(channelId)) return;

    place(children, 50,
        <Menu.MenuItem
            id="vc-cfc-add"
            key="vc-cfc-add"
            label="Add Fake Call"
            icon={PhoneAddIcon}
            leadingAccessory={{ type: "icon", icon: PhoneAddIcon }}
            action={() => openAddCall({
                channelId,
                startedAt: new Date(message.timestamp as any).getTime() + 60_000
            })}
        />
    );
};

function entries(children: any[], channelId: string) {
    if (!isPrivate(channelId)) return;

    place(children, 50,
        <Menu.MenuItem
            id="vc-cfc-channel-add"
            key="vc-cfc-channel-add"
            label="Add Fake Call"
            icon={PhoneAddIcon}
            leadingAccessory={{ type: "icon", icon: PhoneAddIcon }}
            action={() => openAddCall({ channelId })}
        />
    );

    const held = countIn(channelId);
    if (!held) return;

    place(children, 55,
        <Menu.MenuItem
            id="vc-cfc-channel-clear"
            key="vc-cfc-channel-clear"
            label={held === 1 ? "Remove 1 Fake Call" : `Remove ${held} Fake Calls`}
            color="danger"
            icon={TrashIcon}
            leadingAccessory={{ type: "icon", icon: TrashIcon }}
            action={() => {
                const was = callsIn(channelId);
                clearChannel(channelId);
                remember("Remove Fake Calls", () => was.forEach(({ id: _id, ...again }) => addCall(again)));
            }}
        />
    );
}

const channelCtx: NavContextMenuPatchCallback = (children, { channel }: { channel?: Channel; }) => {
    if (!settings.store.channelMenu || !channel?.id) return;
    entries(children, channel.id);
};

const userCtx: NavContextMenuPatchCallback = (children, { channel, user }: { channel?: Channel; user?: User; }) => {
    if (!settings.store.channelMenu) return;

    const channelId = channel?.id ?? (user && ChannelStore.getDMFromUserId(user.id));
    if (channelId) entries(children, channelId);
};

/** Whether the plugin is meant to be on. Checked after waiting, in case it was switched off meanwhile */
let alive = false;

migratePluginSettings("FakeCalls", "CustomPluginFakeCalls");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Goes up on every start, so one still waiting for the guard can tell it was overtaken */
let starts = 0;

export default definePlugin({
    name: "FakeCalls",
    description: "Add calls that never happened.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** What is wrong right now, for Additional Settings. Empty when nothing is */
    hubProblem: problem,

    /** One line for Additional Settings: how many there are */
    hubSummary() {
        const n = total();
        return n ? plural(n, "fake call") : "";
    },

    settingsAboutComponent: () => (
        <About
            menus
            icon={PhoneAddIcon}
            title="Add calls that never happened"
            steps={[
                <>Right-click a message in a DM and choose <strong>Add Fake Call</strong>, or right-click a DM or a person and choose <strong>Add Fake Call</strong>.</>,
                <>Turn on <strong>Still going</strong> for a live timer. Its Join button does nothing.</>,
                <>Right-click a fake call and choose <strong>Remove Fake Call</strong> to take it back.</>
            ]}
        />
    ),

    contextMenus: {
        "message": messageCtx,
        "channel-context": channelCtx,
        "gdm-context": channelCtx,
        "user-context": userCtx
    },

    /** Told by Cloud Sync that the saved copy was replaced, so the next start reads it again */
    dataChanged: invalidate,

    async start() {
        // Only the first start reads from disk. After that the list is already in memory,
        // and not waiting is what lets switching back on happen at once.
        alive = true;
        const reading = load();
        if (reading) {
            await reading;

            // Switched off again while the list was being read, so it stays off - and if
            // another start already finished in the meantime, there is nothing left to do.
            if (!alive || isRunning()) return;
        }
        setRunning(true);

        // Added once and left: there is no taking an interceptor back off, so a second
        // start would stack another copy and every page would be processed twice.
        if (!interceptorRegistered) {
            interceptorRegistered = true;
            FluxDispatcher.addInterceptor(interceptor);
        }

        // The channel on screen was loaded before this started - see Fake Messages.
        const mine = ++starts;
        whenGuarded(() => isRunning() && mine === starts, () => showLoaded(SelectedChannelStore.getChannelId()));
        startLive();
    },

    stop() {
        alive = false;
        setRunning(false);
        stopLive();
        takeAllOffScreen();
    }
});
