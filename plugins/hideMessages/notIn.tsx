/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import ErrorBoundary from "@components/ErrorBoundary";
import { findByCodeLazy } from "@webpack";
import { ChannelStore, React, SelectedChannelStore, useEffect, UserStore, useState } from "@webpack/common";

import { chatsNotIn, setNotIn } from "./search";
import { isOn } from "./shown";

/**
 * Not In: a field in Discord's search Filters window, under In, that leaves DMs out of the
 * search instead of narrowing it to them.
 *
 * It is drawn with the very component In is drawn with, so it looks like Discord's own. Like
 * the rest of that window, nothing changes until Apply Filters, Cancel leaves it as it was,
 * and Clear Filters clears it with the others.
 */

/** What the field holds while the window is open; null while it is shut */
let draft: string[] | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

const same = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id));

/** Called by the Filters window as it draws, so it redraws when the field changes */
export function useNotIn() {
    const [, redraw] = useState(0);
    useState(() => {
        draft = chatsNotIn();
        return 0;
    });

    useEffect(() => {
        const listener = () => redraw(n => n + 1);
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
            draft = null;
        };
    }, []);
}

/** Whether the field differs from the search as it is, which is reason enough to Apply */
export const notInChanged = () => draft !== null && !same(draft, chatsNotIn());

/** Whether the field has anything in it, which is reason enough to Clear */
export const notInSet = () => !!draft?.length;

export function clearNotIn() {
    if (draft === null) return;
    draft = [];
    emit();
}

/** Apply Filters: the search that follows leaves these out */
export function applyNotIn() {
    if (draft !== null) setNotIn(draft);
}

/** Search was cleared: so is what it left out */
export const resetNotIn = () => setNotIn([]);

/**
 * Discord's own hook behind In: it asks the search box which DMs match what was typed and
 * draws each the way In does, a person's avatar or a group's icon
 */
const useInChoices: (searchContext: any, chosen: string[]) => {
    options: any[];
    query: string[];
    setQuery(ids: string[]): void;
    setQueryString(text: string): void;
    handleFocusFilter(): void;
    handleBlurFilter(): void;
} = findByCodeLazy(".FILTER_IN,queryString:");

/** If Discord changes what this is built on, the field goes and the rest of the window stays */
const NotInField = ErrorBoundary.wrap(({ Field, searchContext }: { Field: React.ComponentType<any>; searchContext: any; }) => {
    const { options, query, setQuery, setQueryString, handleFocusFilter, handleBlurFilter } = useInChoices(searchContext, draft ?? []);

    // Clear Filters empties the draft from outside; the hook follows
    useEffect(() => {
        if (draft !== null && !same(draft, query)) setQuery(draft);
    });

    if (draft === null) return null;

    // The same as In gives: who the open DM is with
    const [other] = ChannelStore.getChannel(SelectedChannelStore.getChannelId() ?? "")?.recipients ?? [];
    const { username } = UserStore.getUser(other) ?? UserStore.getCurrentUser();

    return (
        <Field
            label="Not In"
            sublabel="Not sent in any of the selected DMs"
            textPlaceholder={`ex. ${username}`}
            value={query}
            onChange={(next: string[]) => {
                setQuery(next);
                draft = next;
                emit();
            }}
            onFocus={handleFocusFilter}
            onSearchChange={setQueryString}
            onBlur={handleBlurFilter}
            options={options}
            filter
            closeOnSelect={false}
            filterType="FILTER_IN"
            validateFilter={() => true}
        />
    );
}, { noop: true });

/** The field, for a search of DMs; a server's search has channels, not DMs, and gets none */
export const renderNotIn = (searchContext: any, Field: React.ComponentType<any>) =>
    isOn() && searchContext?.type === "DMS" ? <NotInField key="vc-chm-not-in" Field={Field} searchContext={searchContext} /> : null;
