/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { RelationshipStore, useStateFromStores } from "@webpack/common";

import { askFirst } from "../_shared/ask";
import { FRIEND, INCOMING } from "../_shared/friends/people";
import { EyeIcon, EyeOffIcon, PersonOffIcon } from "../_shared/icons";
import { cl, Empty, IconButton, Panel, Row, Rows } from "../_shared/ui";
import { remember } from "../_shared/undo";
import { friends, hiddenRequests, hideAll, infoOf, unhide, unhideAll } from "./store";

function Group({ title, ids, type }: { title: string; ids: string[]; type: number; }) {
    if (!ids.length) return null;

    return (
        <>
            <div className={cl("group-title")}>{title} &mdash; {ids.length}</div>
            <Rows>{ids.map(id => {
                const info = infoOf(id, type);

                return (
                    <Row key={id} image={info.image} name={info.name} detail={info.detail}>
                        <Button size="small" variant="secondary" onClick={() => remember("Unhide", unhide(id))}>
                            Unhide
                        </Button>
                    </Row>
                );
            })}</Rows>
        </>
    );
}

/**
 * Everybody hidden, each with a way back.
 *
 * The usual way is gone: somebody who shows as not added is not in your friends list to be
 * right-clicked.
 */
export function HiddenList() {
    // Told of every change there: somebody hidden from a menu, or a new request that came in
    const [people, requests] = useStateFromStores([RelationshipStore], () => [friends(), hiddenRequests()], [], (a, b) => a.join("/") === b.join("/"));
    const any = people.length + requests.length;

    return (
        <Panel
            title="Hidden"
            count={any}
            actions={
                <>
                    <IconButton icon={EyeOffIcon} variant="secondary" onClick={() => remember("Hide All", hideAll())}>
                        Hide All
                    </IconButton>
                    {!!any && (
                        <IconButton
                            icon={EyeIcon}
                            variant="secondary"
                            onClick={() => askFirst({
                                title: "Unhide everyone?",
                                text: "Every friend and request comes back, and the list of who was hidden is gone for good.",
                                confirm: "Unhide All",
                                run: unhideAll
                            })}
                        >
                            Unhide All
                        </IconButton>
                    )}
                </>
            }
        >
            {!any && (
                <Empty
                    icon={PersonOffIcon}
                    title="Nobody is hidden"
                    text="Right-click a friend and choose Hide Friend, or hide them all at once."
                />
            )}

            {!!any && (
                <div className={cl("rows")}>
                    <Group title="Friends" ids={people} type={FRIEND} />
                    <Group title="Friend requests" ids={requests} type={INCOMING} />
                </div>
            )}
        </Panel>
    );
}
