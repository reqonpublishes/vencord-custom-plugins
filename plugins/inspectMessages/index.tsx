/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { Message } from "@vencord/discord-types";

import { early } from "../_shared/atLoad";
import { hoverButton, startCtrlTracking, stopCtrlTracking } from "../_shared/hoverButton";
import { InspectIcon } from "../_shared/icons";
import { entry, place } from "../_shared/menu";
import { realOf } from "../_shared/shown";
import { About } from "../_shared/ui";
import { tally } from "../_shared/words";
import { EditedPanel } from "./EditedPanel";
import { inspect } from "./InspectModal";
import { settings } from "./settings";
import { count, load, problem, reload, start, stop } from "./store";

const messageCtx: NavContextMenuPatchCallback = (children, { message }: { message?: Message; }) => {
    if (message?.id && settings.store.messageMenu) place(children, 5, entry("vc-cim-inspect", "Inspect Message", InspectIcon, () => inspect(message)));
};

migratePluginSettings("InspectMessages", "CustomPluginInspectMessages", "CustomPluginQuickInspect", "CustomQuickInspect", "QuickInspect");

// Read whether the plugin is on or not: the settings page lists them
setTimeout(() => void load(), 0);

export default definePlugin({
    name: "InspectMessages",
    description: "Change what a message says and when it was sent.",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    // A chat has to be right before Discord draws it, not a moment after
    get startAt() { return early("InspectMessages"); },

    settings,

    /** What is wrong right now, for Reqord Settings. Empty when nothing is */
    hubProblem: problem,

    /** The list, for the Messages page of Reqord Settings */
    hubList: { label: "Changed", count, Panel: EditedPanel },

    /** One line for Reqord Settings: how many there are */
    hubSummary: () => tally({ "changed message": count() }),

    settingsAboutComponent: () => (
        <About
            icon={InspectIcon}
            title="Change how a message looks to you"
            steps={[
                <>Right-click a message and choose <strong>Inspect Message</strong>. Holding Ctrl over a message shows a button for it too.</>,
                <>Change its text, its files, when it was sent, the edited tag or the mention highlight.</>,
                <>Open it again and choose <strong>Revert</strong> to show the real message.</>
            ]}
        />
    ),

    // Where Discord takes something off a message to send it on: that is what the message really says
    patches: [
        {
            // The box to edit a message in. Whether you changed anything goes by what it said
            find: /\?\(0,\i\.jsx\)\(\i,\{channel:\i,message:\i\}\):\(0,\i\.jsx\)\(\i\.\i,\{message:\i,content:\i,compact:/,
            noWarn: true,
            replacement: {
                match: /(\?\(0,\i\.jsx\)\(\i,\{channel:\i,message:)(\i)(?=\}\):\(0,\i\.jsx\)\(\i\.\i,\{message:\i,content:\i,compact:)/,
                replace: "$1$self.real($2)"
            }
        },
        {
            // What a thread is called when it is made from a message
            find: "?.embeds?.[0]?.rawTitle??\"\"",
            noWarn: true,
            replacement: {
                match: /(null==\i\?null:)(\i\.\i\.getMessage\(\i\.id,\i\))(?=,\i=\i\?\.getContentMessage\(\))/,
                replace: "$1$self.real($2)"
            }
        },
        {
            // Discord's server comes up with a name for it
            find: ".AI_TITLE,body:{content:",
            noWarn: true,
            replacement: {
                match: /(let \i=)(\i\.\i\.getMessage\(\i\.id,\i\))(?=;\i=function\(\i\)\{if\(null==\i\)return null;if\(""!==\i\.content\.trim\(\)\))/,
                replace: "$1$self.real($2)"
            }
        }
    ],
    // Without them only the text you see is used there, and it is in front of you before anything is sent
    patchesLive: () => true,
    real: realOf,

    contextMenus: {
        "message": messageCtx
    },

    messagePopoverButton: hoverButton(settings, InspectIcon, message => ({ label: "Inspect", icon: InspectIcon, onClick: () => inspect(message) })),

    /** Told by Cloud Sync that the saved copy was replaced */
    dataChanged: reload,

    start() {
        startCtrlTracking("InspectMessages");
        return start();
    },

    stop() {
        stopCtrlTracking("InspectMessages");
        stop();
    }
});
