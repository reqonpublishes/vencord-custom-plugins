/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { localStorage } from "@utils/localStorage";
import { useTimer } from "@utils/react";
import { formatDuration } from "@utils/text";
import definePlugin, { OptionType } from "@utils/types";
import { findStoreLazy } from "@webpack";
import { Tooltip, VoiceStateStore } from "@webpack/common";

import { cl } from "../_shared/classes";
import { PhoneIcon } from "../_shared/icons";
import { timeOf } from "../_shared/snowflake";
import { Stage } from "../_shared/Stage";
import { shortTime } from "../_shared/time";

const CallStore: any = findStoreLazy("CallStore");

/** What it is going to say, where Discord has the call you are in */
function Preview() {
    const { show, format } = settings.use(["show", "format"]);
    const [call, you] = [4946, 912].map(seconds => formatDuration(seconds * 1000, format === "human"));

    return (
        <Stage>
            <div className={cl("stage-call")}>
                <span className={cl("stage-phone")}><PhoneIcon size="sm" /></span>
                <div className={cl("stage-text")}>
                    <div className={cl("stage-name")}>Voice Connected</div>
                    <div className={cl("stage-time")}>{{ call, you, both: `${call}, you ${you}` }[show]} · General</div>
                </div>
            </div>
        </Stage>
    );
}

const settings = definePluginSettings({
    preview: {
        type: OptionType.COMPONENT,
        component: Preview
    },
    show: {
        type: OptionType.SELECT,
        displayName: "Show",
        description: "",
        options: [
            { value: "call", label: "Whole call", default: true },
            { value: "you", label: "Your time" },
            { value: "both", label: "Both" }
        ]
    },
    format: {
        type: OptionType.SELECT,
        displayName: "Format",
        description: "",
        options: [
            { value: "human", label: "1h 22m 26s", default: true },
            { value: "stopwatch", label: "01:22:26" }
        ]
    }
});

interface Call {
    channelId: string;
    /** When it began, and when you joined it */
    started: number;
    joined: number;
    /** When you were last in it */
    seen: number;
}

const KEY = "vc-ctl-joined";
/** A restart takes well under this. After longer it is another call */
const RESTART = 3 * 60_000;

/**
 * The call you are in, written down for as long as you are. A restart takes you out of it and puts
 * you back, and Discord then says you only just joined.
 *
 * A call in a DM began when Discord posted its message. In a server nothing says when it did, so that
 * is since when anybody has been there.
 */
function callIn(channelId: string): Call {
    const now = Date.now();
    const last: Partial<Call> | null = JSON.parse(localStorage.getItem(KEY) ?? "null");
    const before = last?.channelId === channelId && now - last.seen! < RESTART ? last : null;

    const since = (state: any) => state?.connectedAt ? state.connectedAt * 1000 : now;
    const joined = Math.min(before?.joined ?? now, since(VoiceStateStore.getVoiceStateForChannel(channelId)));

    const message = CallStore.getMessageId(channelId);
    const others = Object.values(VoiceStateStore.getVoiceStatesForChannel(channelId)).map(since);
    const started = Math.min(joined, message ? timeOf(message) : Math.min(before?.started ?? now, ...others));

    const call = { channelId, started, joined, seen: now };
    localStorage.setItem(KEY, JSON.stringify(call));
    return call;
}

let running = false;

const Time = ErrorBoundary.wrap(({ channelId }: { channelId: string; }) => {
    const { show, format } = settings.use(["show", "format"]);
    // Drawn again every second
    useTimer({ deps: [channelId] });
    if (!running) return null;

    const { started, joined } = callIn(channelId);
    const long = (since: number) => formatDuration(Math.max(0, Date.now() - since), format === "human");
    const says = { call: long(started), you: long(joined), both: `${long(started)}, you ${long(joined)}` };

    return (
        <Tooltip text={`Started ${shortTime(started)}, you joined ${shortTime(joined)}`}>
            {props => <span {...props} style={{ fontVariantNumeric: "tabular-nums" }}>{says[show]} · </span>}
        </Tooltip>
    );
}, { noop: true });

export default definePlugin({
    name: "CallLength",
    description: "Shows how long a call has been going, also after a restart",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    patches: [
        {
            // Where the call is, under Voice Connected. How long it has been going stands in front of that
            find: '("RTCConnectionMenu",',
            replacement: {
                match: /(?<=,\i=)null!=(\i)\?`\$\{\i\} \/ \$\{\1\}`:\i(?=,\i=\i\.\i\.CHANNEL\((\i)\.guild_id)/,
                replace: "[$self.time($2.id),$&]"
            }
        }
    ],

    time: (channelId: string) => <Time key="vc-call-length" channelId={channelId} />,

    start() {
        running = true;
    },

    stop() {
        running = false;
    }
});
