/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useEffect, useRef, useState } from "@webpack/common";

import { cl } from "./classes";
import { addressOf, PickedFile, readFiles } from "./files";
import { CloseIcon, PlusIcon } from "./icons";
import { Section } from "./ui";

/** What a file is shown as while it is on its way to a message */
function Preview({ file }: { file: PickedFile; }) {
    if (file.type.startsWith("image/")) return <img src={addressOf(file)} alt="" draggable={false} />;
    if (file.type.startsWith("video/")) return <video src={addressOf(file)} muted preload="metadata" />;
    return <span>{file.name}</span>;
}

/** The list with the file of that id in another place */
function moved(files: PickedFile[], id: string, to: number) {
    const others = files.filter(one => one.id !== id);
    return [...others.slice(0, to), ...files.filter(one => one.id === id), ...others.slice(to)];
}

/** The files on a message, in their order. Pick, paste or drop them, and drag one to move it */
export function FilesField({ files, onChange, onError }: { files: PickedFile[]; onChange(files: PickedFile[]): void; onError(text: string): void; }) {
    const input = useRef<HTMLInputElement>(null);
    const [moving, setMoving] = useState<string | null>(null);
    /** Whether files are being dragged over the window */
    const [over, setOver] = useState(false);

    // Reading one takes a moment, and there may be others by then
    const now = useRef(files);
    now.current = files;

    const add = (picked: File[]) => readFiles(picked).then(
        read => onChange([...now.current, ...read]),
        () => onError("That file could not be read.")
    );

    // Pasted or dropped anywhere on the window. Discord would upload them to the chat behind it
    useEffect(() => {
        const take = (event: ClipboardEvent | DragEvent) => {
            const data = "clipboardData" in event ? event.clipboardData : event.dataTransfer;
            if (!data?.types.includes("Files")) return;

            event.preventDefault();
            event.stopPropagation();
            setOver(event.type.startsWith("drag"));
            if (data.files.length) void add([...data.files]);
        };

        const events = ["paste", "dragenter", "dragover", "drop"] as const;
        // Out of Discord altogether
        const leave = (event: DragEvent) => void (event.relatedTarget || setOver(false));
        for (const name of events) window.addEventListener(name, take, true);
        window.addEventListener("dragleave", leave, true);
        return () => {
            window.removeEventListener("dragleave", leave, true);
            for (const name of events) window.removeEventListener(name, take, true);
        };
    }, []);

    return (
        <Section title="Files">
            <div className={cl("files", over ? "files-over" : "")}>
                {files.map((file, place) => (
                    <div
                        key={file.id}
                        className={cl("file", moving === file.id ? "file-moving" : "")}
                        title={file.name}
                        draggable
                        onDragStart={event => {
                            // Firefox drags nothing that carries nothing
                            event.dataTransfer.setData("application/x-vc-file", file.id);
                            setMoving(file.id);
                        }}
                        onDragEnd={() => setMoving(null)}
                        onDragOver={event => {
                            if (!moving) return;
                            event.preventDefault();
                            if (moving !== file.id) onChange(moved(files, moving, place));
                        }}
                    >
                        <Preview file={file} />
                        <button type="button" className={cl("file-remove")} aria-label={`Remove ${file.name}`} onClick={() => onChange(files.filter(one => one !== file))}>
                            <CloseIcon size="xxs" />
                        </button>
                    </div>
                ))}
                <button type="button" className={cl("file-add")} onClick={() => input.current?.click()}>
                    <PlusIcon size="md" />
                    {files.length ? "Add more" : "Add files"}
                </button>
            </div>

            <input
                ref={input}
                type="file"
                multiple
                hidden
                onChange={({ currentTarget }) => {
                    void add([...currentTarget.files ?? []]);
                    // So the same one can be picked again
                    currentTarget.value = "";
                }}
            />
        </Section>
    );
}
