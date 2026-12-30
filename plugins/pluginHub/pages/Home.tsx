/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { wrapTab } from "@components/settings/tabs/BaseTab";
import { React, Tooltip } from "@webpack/common";

import { Switch, SwitchRow } from "../../_shared/native";
import { Group } from "../../_shared/ui";
import { applying, Entry, flipAll, installed, isOn, isView, isWaiting, problemOf, statusOf, usable } from "../hub";
import { isProtecting, raisedForShare } from "../protect";
import { settings } from "../settings";
import { cl, flip, Page, ReloadNeeded, useUpdate } from "./parts";
import { opens } from "./Window";

/** A plugin: its switch, how much it is doing, and what is wrong with it if anything is. A press opens it */
function Tile({ entry, update }: { entry: Entry; update(): void; }) {
    const { plugin, label, icon: Icon, how } = entry;
    const id = React.useId();
    const open = opens(entry, update);
    const waiting = isWaiting(plugin);
    const problem = waiting ? "Reload needed" : isOn(plugin) && problemOf(plugin);

    return (
        <Tooltip text={how} {...{ delay: 500 }}>
            {(props: any) => (
                <div {...props} className={cl("tile", open ? "tile-click" : "")} onClick={() => { props.onClick?.(); open?.(); }}>
                    <div className={cl("tile-line")}>
                        <Icon size="md" />
                        <div onClick={event => event.stopPropagation()}>
                            <Switch labelledBy={id} checked={waiting || isOn(plugin)} onChange={on => { flip(entry, on); update(); }} />
                        </div>
                    </div>
                    <div className={cl("tile-line")}>
                        {open
                            ? <button type="button" id={id} className={cl("tile-name")}>{label}</button>
                            : <span id={id} className={cl("tile-name")}>{label}</span>}
                        <span className={cl("tile-status")}>{statusOf(plugin)}</span>
                    </div>
                    {problem && <div className={cl("tile-problem")} role="alert">{problem}</div>}
                </div>
            )}
        </Tooltip>
    );
}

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
        <Group title="Overview">
            <ReloadNeeded entries={usable()} />
            <SwitchRow label="All plugins" description={`${live} of ${views} on`} checked={!!live} disabled={!views} onChange={flipThem} />
            <SwitchRow
                label="Screen Share Protection"
                description={isProtecting() ? "On right now" : "Keeps Inspect and Hide on while you share"}
                checked={shareProtection}
                onChange={on => void (settings.store.shareProtection = on)}
            />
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
                return !!entries.length && (
                    <Group key={section} title={title}>
                        <div className={cl("tiles")}>
                            {entries.map(entry => <Tile key={entry.plugin} entry={entry} update={update} />)}
                        </div>
                    </Group>
                );
            })}
        </Page>
    );
}

export const HomePage = wrapTab(Home, "Home");
