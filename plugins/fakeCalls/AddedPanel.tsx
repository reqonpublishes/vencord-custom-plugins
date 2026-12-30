/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { PhoneIcon } from "../_shared/icons";
import { MadePanel } from "../_shared/made/Panel";
import { plural } from "../_shared/words";
import { openEditCall } from "./CallModal";
import { calls, FakeCall, isMissed } from "./store";

/** What one is, in words */
function describe(one: FakeCall) {
    if (one.endedAt === null) return "Ongoing call";
    if (isMissed(one)) return "Missed call";

    const minutes = Math.round((one.endedAt - one.startedAt) / 60_000);
    return `Call, ${minutes < 1 ? "under a minute" : minutes < 60 ? plural(minutes, "minute") : plural(Math.round(minutes / 6) / 10, "hour")}`;
}

/** Every fake call, by chat */
export const AddedPanel = () => (
    <MadePanel
        list={calls}
        noun="fake call"
        icon={PhoneIcon}
        how="Right-click a message or DM to add one"
        at={one => one.startedAt}
        view={one => ({ text: describe(one) })}
        edit={openEditCall}
        filters={[{ label: "Missed", test: isMissed }, { label: "Ongoing", test: one => one.endedAt === null }]}
    />
);
