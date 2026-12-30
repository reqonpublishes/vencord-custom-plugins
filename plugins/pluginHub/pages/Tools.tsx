/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { wrapTab } from "@components/settings/tabs/BaseTab";

import { Group } from "../../_shared/ui";
import { installed } from "../hub";
import { Page, ReloadNeeded, useUpdate } from "./parts";
import { Tiles } from "./Tile";

function Tools() {
    const update = useUpdate();
    const tools = installed().filter(({ section }) => section === "tools");

    return (
        <Page>
            <Group>
                <ReloadNeeded entries={tools} />
                <Tiles entries={tools} update={update} explain />
            </Group>
        </Page>
    );
}

export const ToolsPage = wrapTab(Tools, "Tools");
