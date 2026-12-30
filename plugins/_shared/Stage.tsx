/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./stage.css";

import { Parser } from "@webpack/common";
import type { ReactNode } from "react";

import { cl } from "./classes";
import { addressOf, PickedFile } from "./files";
import { PersonIcon, PhoneIcon } from "./icons";
import { personOf } from "./people";
import { write } from "./time";
import { Face } from "./ui";

/** How something is going to look, at the top of the window it is made in */
export const Stage = ({ children }: { children: ReactNode; }) => <div className={cl("stage")} aria-label="Preview">{children}</div>;

/** What somebody said, on one line */
const Answered = ({ authorId, text, ping }: { authorId?: string; text: string; ping: boolean; }) => {
    const { name, image } = authorId ? personOf(authorId) : { name: "Unknown user", image: null };
    return (
        <div className={cl("stage-reply")}>
            {image && <img src={image} alt="" />}
            <strong>{ping && "@"}{name}</strong>
            <span>{text}</span>
        </div>
    );
};

/** A message as the chat is going to show it */
export function MessagePreview({ authorId, at, content, edited, highlight, files = [], reply }: {
    /** Empty while nobody is picked */
    authorId: string;
    at: number;
    content: string;
    edited?: boolean;
    highlight?: boolean;
    files?: PickedFile[];
    reply?: { authorId?: string; text: string; ping: boolean; };
}) {
    const { name, image } = authorId ? personOf(authorId) : { name: "Nobody", image: null };

    return (
        <Stage>
            <div className={cl("stage-message", highlight ? "stage-highlight" : "")}>
                {reply && <Answered {...reply} />}
                <div className={cl("stage-line")}>
                    <Face name={name} image={image} icon={PersonIcon} />
                    <div className={cl("stage-text")}>
                        <div className={cl("stage-head")}>
                            <span className={cl("stage-name")}>{name}</span>
                            <span className={cl("stage-time")}>{write(at, { day: "numeric", month: "numeric", year: "2-digit", hour: "numeric", minute: "2-digit" })}</span>
                        </div>
                        <div className={cl("stage-content")}>
                            {content.trim() ? Parser.parse(content) : !files.length && <span className={cl("stage-none")}>Your message</span>}
                            {edited && <span className={cl("stage-edited")}> (edited)</span>}
                        </div>
                        {!!files.length && (
                            <div className={cl("stage-files")}>
                                {files.slice(0, 4).map(file => file.type.startsWith("image/")
                                    ? <img key={file.id} src={addressOf(file)} alt="" />
                                    : <span key={file.id}>{file.name}</span>)}
                                {files.length > 4 && <span>+{files.length - 4}</span>}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </Stage>
    );
}

/** A call as the chat is going to show it */
export const CallPreview = ({ says, at, missed, people }: { says: string; at: number; missed: boolean; people: string[]; }) => (
    <Stage>
        <div className={cl("stage-call")}>
            <span className={cl("stage-phone", missed ? "stage-missed" : "")}><PhoneIcon size="sm" /></span>
            <div className={cl("stage-text")}>
                <div className={cl("stage-name")}>{says}</div>
                <div className={cl("stage-time")}>{write(at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</div>
            </div>
            <div className={cl("stage-people")}>
                {people.slice(0, 4).map(id => <Face key={id} name={personOf(id).name} image={personOf(id).image} icon={PersonIcon} />)}
            </div>
        </div>
    </Stage>
);
