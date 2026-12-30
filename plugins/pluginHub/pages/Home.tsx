/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { wrapTab } from "@components/settings/tabs/BaseTab";
import { React } from "@webpack/common";

import { Art } from "../../_shared/art";
import { ChevronDownIcon, ChevronUpIcon } from "../../_shared/icons";
import { Module, Modules } from "../../_shared/Module";
import { Button, IconButton, Switch, SwitchRow } from "../../_shared/native";
import { Group } from "../../_shared/ui";
import { applying, flipAll, installed, isView, usable } from "../hub";
import { isProtecting, raisedForShare } from "../protect";
import { settings } from "../settings";
import { Page, ReloadNeeded, useUpdate } from "./parts";
import { PluginTiles } from "./Plugins";

const showsOptions = { icon: ChevronDownIcon, label: "Show Options" };
const hidesOptions = { icon: ChevronUpIcon, label: "Hide Options" };

/** Screen Share Protection, with its options under it once they are asked for */
function ShareProtection() {
    const { shareProtection, streamerMode, hideNewWhileSharing, sharePlain } = settings.use(["shareProtection", "streamerMode", "hideNewWhileSharing", "sharePlain"]);
    const { store } = settings;
    const [open, setOpen] = React.useState(false);
    const id = React.useId();
    const toggle = () => setOpen(!open);

    return (
        <Module
            icon={<Art of="ShareProtection" off={!shareProtection} />}
            name="Screen Share Protection"
            nameId={id}
            detail={isProtecting() ? "On right now" : "Keeps Inspect and Hide on while you share"}
            onPress={toggle}
            expanded={open}
            below={open && (
                <>
                    <SwitchRow
                        label="Include Streamer Mode"
                        description="Counts as sharing your screen"
                        checked={streamerMode}
                        disabled={!shareProtection}
                        onChange={on => void (store.streamerMode = on)}
                    />
                    <SwitchRow
                        label="Hide new DMs and friend requests"
                        description="Until you stop sharing"
                        checked={hideNewWhileSharing}
                        disabled={!shareProtection}
                        onChange={on => void (store.hideNewWhileSharing = on)}
                    />
                    <SwitchRow
                        label="Look like plain Discord"
                        description="Hides Vencord, these pages and your other plugins"
                        checked={sharePlain}
                        disabled={!shareProtection}
                        onChange={on => void (store.sharePlain = on)}
                    />
                </>
            )}
        >
            <IconButton {...open ? hidesOptions : showsOptions} onClick={toggle} />
            <Switch labelledBy={id} checked={shareProtection} onChange={on => void (store.shareProtection = on)} />
        </Module>
    );
}

/** All of them at once, and Screen Share Protection */
function Overview({ update }: { update(): void; }) {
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
        <Group title="Overview">
            <Modules>
                <ReloadNeeded entries={usable()} />
                <Module icon={<Art of="All" off={!live} />} name={`${live} of ${views} plugins on`} detail={live ? "Showing your changes" : "Showing the real Discord"}>
                    <Button text={live ? "Turn Off" : "Turn On"} variant="primary" disabled={!views} onClick={flipThem} />
                </Module>
                <ShareProtection />
            </Modules>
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
                return !!entries.length && <Group key={section} title={title}><PluginTiles entries={entries} update={update} /></Group>;
            })}
        </Page>
    );
}

export const HomePage = wrapTab(Home, "Home");
