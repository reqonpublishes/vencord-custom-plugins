/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ListOrLink } from "../_shared/chats";
import { PhoneIcon } from "../_shared/icons";
import { MadePanel } from "../_shared/made/Panel";
import { myId } from "../_shared/people";
import { plural } from "../_shared/words";
import { openEditCall } from "./CallModal";
import { calls, FakeCall } from "./store";

const isMissed = (one: FakeCall) => !one.participants.includes(myId()!);

/** What one is, in words */
function describe(one: FakeCall) {
    if (one.endedAt === null) return "Call, still going";

    const minutes = Math.round((one.endedAt - one.startedAt) / 60_000);
    if (isMissed(one)) return "Missed call";
    return minutes < 1 ? "Call, under a minute" : `Call, ${minutes < 60 ? plural(minutes, "minute") : plural(Math.round(minutes / 6) / 10, "hour")}`;
}

/** Every fake call, by chat */
export function AddedPanel() {
    return (
        <MadePanel
            list={calls}
            noun="fake call"
            icon={PhoneIcon}
            how="Right-click a message in a DM and choose Add Fake Call."
            at={one => one.startedAt}
            view={one => ({ now: describe(one), words: describe(one) })}
            edit={openEditCall}
            filters={[{ label: "Missed", test: isMissed }, { label: "Still going", test: one => one.endedAt === null }]}
        />
    );
}

/** In the plugin's own window: a way to the list on Reqord Settings, or the list itself */
export function AddedSetting() {
    return (
        <ListOrLink plugin="FakeCalls" label={calls.count() ? plural(calls.count(), "fake call") : "No fake calls"}>
            <AddedPanel />
        </ListOrLink>
    );
}
