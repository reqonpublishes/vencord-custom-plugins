/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { wrapTab } from "@components/settings/tabs/BaseTab";

import { Group } from "../../_shared/ui";
import { applying, flipAll, installed, isView, usable } from "../hub";
import { isProtecting, raisedForShare } from "../protect";
import { settings } from "../settings";
import { cl, Page, ReloadNeeded, useUpdate } from "./parts";
import { Tile, Tiles } from "./Tile";

/** All of them at once, and Screen Share Protection */
function Overview({ update }: { update(): void; }) {
    const { shareProtection } = settings.use(["shareProtection"]);
    const views = usable().filter(isView).length;
    const live = applying().length;

    const flipThem = () => {
        const were = flipAll(settings.store.paused);
        // Not those a share switched on. You had them off, and this is not what turns them on for good
        const lent = raisedForShare();
        settings.store.paused = were.filter(name => !lent.includes(name));
        update();
    };

    return (
        <Group>
            <ReloadNeeded entries={usable()} />
            <div className={cl("tiles")}>
                <Tile art="All" size="wide" name="All plugins" text={`${live} of ${views} on`} on={!!live} disabled={!views} onFlip={flipThem} />
                <Tile
                    art="ShareProtection"
                    size="wide"
                    name="Screen Share Protection"
                    text={isProtecting() ? "On right now" : "Keeps Inspect and Hide on while you share"}
                    on={shareProtection}
                    onFlip={on => void (settings.store.shareProtection = on)}
                />
            </div>
        </Group>
    );
}

const GROUPS = { inspect: "Inspect", hide: "Hide", fake: "Fake" };

function Home() {
    const update = useUpdate();

    return (
        <Page>
            <Overview update={update} />
            {Object.entries(GROUPS).map(([section, title]) => {
                const entries = installed().filter(entry => entry.section === section);
                return !!entries.length && <Group key={section} title={title}><Tiles entries={entries} update={update} /></Group>;
            })}
        </Page>
    );
}

export const HomePage = wrapTab(Home, "Home");
