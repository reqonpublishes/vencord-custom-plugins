/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SelectedGuildStore, SortedGuildStore, useStateFromStores } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { EyeIcon, EyeOffIcon, HashIcon } from "../_shared/icons";
import { cl, Empty, IconButton, Panel, RoundButton, Row, Rows } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { channelInfo, channels, hideAll, serverInfo, servers, showAll, showChannel, showServer } from "./store";

/** The servers and channels that are hidden, each with a way back */
export function HiddenList() {
    // Told of every change there, also of one made from a menu
    const [serverIds, channelIds] = useStateFromStores(
        [SortedGuildStore],
        () => [servers.ids(), channels.ids()],
        [],
        (a, b) => a.join("|") === b.join("|")
    );
    const count = serverIds.length + channelIds.length;

    return (
        <Panel
            title="Hidden"
            count={count}
            actions={
                <>
                    <IconButton icon={EyeOffIcon} variant="secondary" onClick={() => remember("Hide All Servers", hideAll(SelectedGuildStore.getGuildId()))}>
                        Hide All Servers
                    </IconButton>
                    {!!count && (
                        <IconButton
                            icon={EyeIcon}
                            variant="secondary"
                            onClick={() => askFirst({
                                title: "Unhide every server and channel?",
                                text: "They all come back, and the list of which were hidden is gone for good.",
                                confirm: "Unhide All",
                                run: showAll
                            })}
                        >
                            Unhide All
                        </IconButton>
                    )}
                </>
            }
        >
            {!count && (
                <Empty
                    icon={EyeOffIcon}
                    title="Nothing hidden"
                    text="Right-click a server and choose Hide Server, or a channel and choose Hide Channel."
                />
            )}

            {!!count && (
                <div className={cl("rows")}>
                    {!!serverIds.length && <div className={cl("group-title")}>Servers &mdash; {serverIds.length}</div>}
                    <Rows>
                        {serverIds.map(id => (
                            <Row key={id} round={false} {...serverInfo(id)}>
                                <RoundButton icon={EyeIcon} label="Unhide" onClick={() => remember("Unhide Server", showServer(id))} />
                            </Row>
                        ))}
                    </Rows>

                    {!!channelIds.length && <div className={cl("group-title")}>Channels &mdash; {channelIds.length}</div>}
                    <Rows>
                        {channelIds.map(id => (
                            <Row key={id} round={false} icon={HashIcon} {...channelInfo(id)}>
                                <RoundButton icon={EyeIcon} label="Unhide" onClick={() => remember("Unhide Channel", showChannel(id))} />
                            </Row>
                        ))}
                    </Rows>
                </div>
            )}
        </Panel>
    );
}
