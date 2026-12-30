/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { PrivateChannelSortStore, useStateFromStores } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { EyeIcon, EyeOffIcon, GroupIcon } from "../_shared/icons";
import { Empty, IconButton, Panel, Row, Rows } from "../_shared/ui";
import { done } from "../_shared/undo";
import { hideAll, hideChat, infoOf, listed, showAll, showChat } from "./store";

/** The DMs that are hidden right now, each with a way back */
export function HiddenList() {
    // Told of every change there: a DM hidden from a menu, or a new one that came in
    const ids = useStateFromStores([PrivateChannelSortStore], listed, [], (a, b) => a.join() === b.join());

    return (
        <Panel
            title="Hidden DMs"
            count={ids.length}
            actions={
                <>
                    <IconButton icon={EyeOffIcon} variant="secondary" onClick={hideAll}>
                        Hide All
                    </IconButton>
                    {!!ids.length && (
                        <IconButton
                            icon={EyeIcon}
                            variant="secondary"
                            onClick={() => askFirst({
                                title: "Unhide every DM?",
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
            {!ids.length && (
                <Empty
                    icon={EyeOffIcon}
                    title="No hidden DMs"
                    text="Right-click a conversation and choose Hide DM, or hide them all at once."
                />
            )}

            {!!ids.length && (
                <Rows>
                    {ids.map(id => {
                        const info = infoOf(id);

                        return (
                            <Row
                                key={id}
                                image={info.image}
                                icon={info.group ? GroupIcon : undefined}
                                name={info.name}
                                detail={info.detail}
                            >
                                <Button
                                    size="small"
                                    variant="secondary"
                                    onClick={() => done("Unhide DM", () => showChat(id), () => hideChat(id))}
                                >
                                    Unhide
                                </Button>
                            </Row>
                        );
                    })}
                </Rows>
            )}
        </Panel>
    );
}
