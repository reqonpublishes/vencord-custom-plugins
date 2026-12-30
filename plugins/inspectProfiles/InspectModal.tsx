/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { RenderModalProps } from "@vencord/discord-types";
import { loadUserSettingsModal, openModalLazy, ScrollerThin, useEffect, useState } from "@webpack/common";

import { TextButton } from "../_shared/native";
import { myId } from "../_shared/people";
import { Hint, Tabs } from "../_shared/ui";
import { Window } from "../_shared/Window";
import { AppearanceTab } from "./AppearanceTab";
import { BadgesTab } from "./BadgesTab";
import { CollectiblesTab } from "./Collectibles";
import { realOutbox } from "./presence";
import { PresetsTab } from "./PresetsTab";
import { Preview } from "./Preview";
import { cl, Edit, realOf } from "./profile";
import { ProfileTab } from "./ProfileTab";
import { profileLoaded } from "./rewrite";
import { loadWhole } from "./steal";
import { Look, lookFor, setLook } from "./store";

const TABS = [
    ["profile", "Profile"],
    ["appearance", "Appearance"],
    ["collectibles", "Collectibles"],
    ["badges", "Badges"],
    ["presets", "Presets"]
] as const;

/** Change how somebody's profile looks. What is shown on the left is saved at the end */
function InspectModal({ rootProps, userId }: { rootProps: RenderModalProps; userId: string; }) {
    const [look, setLookNow] = useState<Look>(() => ({ ...lookFor(userId) }));
    const [tab, setTab] = useState<typeof TABS[number][0]>("profile");

    // From how it is at that moment: two quick clicks would otherwise both start from the same one
    const set: Edit["set"] = change => setLookNow(before => {
        const next: any = { ...before, ...(typeof change === "function" ? change(before) : change) };
        for (const key in next) if (next[key] === undefined) delete next[key];
        return next;
    });

    // Discord asks for these when a profile is opened
    const [isLoaded, setLoaded] = useState(() => profileLoaded(userId) && !!realOutbox(userId));
    useEffect(() => {
        if (!isLoaded) void loadWhole(userId).then(() => setLoaded(true));
    }, []);

    const save = () => {
        const { globalName, username, ...rest } = look;
        // Nobody has no name at all
        setLook(userId, { ...rest, ...globalName?.trim() && { globalName }, ...username?.trim() && { username } });
        rootProps.onClose();
    };

    const edit = { userId, look, set };

    return (
        <Window
            {...rootProps}
            size="xl"
            title={userId === myId() ? "Inspect Your Profile" : `Inspect ${realOf(userId).name}`}
            actions={[
                { text: "Save", variant: "primary", onClick: save },
                { text: "Cancel", variant: "secondary", onClick: rootProps.onClose }
            ]}
        >
            <div className={cl("window")}>
                <div className={cl("side")}>
                    <Preview {...edit} />
                    {!!Object.keys(look).length && <TextButton text="Reset Profile" onClick={() => setLookNow({})} />}
                    {!isLoaded && <Hint>Loading…</Hint>}
                </div>
                <div className={cl("main")}>
                    <Tabs tabs={TABS} picked={tab} onPick={setTab} />
                    {/* As high for every tab, so the window stays as it is */}
                    <ScrollerThin key={tab} className={cl("scroller")} fade>
                        {tab === "profile" && <ProfileTab {...edit} />}
                        {tab === "appearance" && <AppearanceTab {...edit} />}
                        {tab === "collectibles" && <CollectiblesTab {...edit} />}
                        {tab === "badges" && <BadgesTab {...edit} />}
                        {tab === "presets" && <PresetsTab {...edit} use={next => setLookNow({ ...next })} />}
                    </ScrollerThin>
                </div>
            </div>
        </Window>
    );
}

export const openInspect = (userId: string) => void openModalLazy(async () => {
    // Its color picker comes with Discord's own settings
    await loadUserSettingsModal().catch(() => { });
    return rootProps => <InspectModal rootProps={rootProps} userId={userId} />;
});
