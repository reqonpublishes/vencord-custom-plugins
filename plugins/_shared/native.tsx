/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button as VencordButton, TextButton as VencordTextButton } from "@components/Button";
import { FormSwitch } from "@components/FormSwitch";
import { Switch as VencordSwitch } from "@components/Switch";
import { filters, find } from "@webpack";
import { TextInput as RealTextInput, Tooltip } from "@webpack/common";
import type { ComponentProps, ComponentType, ReactNode } from "react";

import { cl } from "./classes";
import type { IconComponent } from "./icons";

/**
 * Discord's own controls, the ones its settings are made of.
 *
 * Each is found by something in its code. Should an update change that, a plainer one stands in, so
 * everything still works. tools/check/patches.mjs says when that has happened.
 */
export const MARKS = {
    switch: ['"data-mana-component":"switch"'],
    switchRow: [/\{switchIconsEnabled:\i\}=\i\.useContext\(\i\.\i\),\i=void 0!==\i\.hasIcon/],
    field: ['"data-interactive":', '"data-has-description":'],
    button: ['"data-mana-component":"button"'],
    textButton: ['"data-mana-component":"text-button"'],
    chips: [/layout:(\i)="default",size:\i="inline"===\1\?"sm":"md"/],
    select: ['"data-mana-component":"select"'],
    checkbox: ['"data-mana-component":"checkbox"']
};

/** One of them, looked for when it is first drawn */
function own<Props extends object>(which: keyof typeof MARKS, Spare: ComponentType<any>): ComponentType<Props> {
    let Found: ComponentType<any> | undefined;

    return function Own(props: Props) {
        Found ??= find(filters.componentByCode(...MARKS[which]), { isIndirect: true }) ?? Spare;
        const One = Found!;
        return <One {...props} />;
    };
}

// ---------------------------------------------------------------- on or off

interface OnOff {
    checked: boolean;
    disabled?: boolean;
    onChange(on: boolean): void;
}

/** A switch by itself. What it is for is said by whatever has the id in `labelledBy` */
export const Switch = own<OnOff & { id?: string; labelledBy?: string; describedBy?: string; }>("switch", VencordSwitch);

/** One with its name in front of it */
export const SwitchRow = own<OnOff & { label: string; description?: ReactNode; }>("switchRow",
    ({ label, checked, ...props }) => <FormSwitch {...props} title={label} value={checked} hideBorder />);

/** A box to tick */
export const Checkbox = own<{ checked: boolean; label?: string; displayOnly?: boolean; onChange?(on: boolean): void; }>("checkbox",
    ({ checked, label, onChange }) => <label><input type="checkbox" checked={checked} readOnly={!onChange} onChange={() => onChange?.(!checked)} />{label}</label>);

// ---------------------------------------------------------------- a control with its name

/** What a control gets from the row it is in, so a screen reader knows what it is for */
interface FieldIds { controlId?: string; labelId?: string; describedById?: string; }

/** Something with a name, and maybe a line under that: above the control, or in front of it */
export const Field = own<{
    label: string;
    description?: ReactNode;
    layout?: "vertical" | "horizontal";
    children: ReactNode | ((ids: FieldIds) => ReactNode);
}>("field", ({ label, description, layout, children }) => (
    <div className={cl("field", layout === "horizontal" ? "field-across" : "")}>
        <div className={cl("field-text")}>{label}{description && <div className={cl("detail")}>{description}</div>}</div>
        {typeof children === "function" ? children({}) : children}
    </div>
));

/** Its text field, which takes an icon or more in front of the text */
export const TextInput = RealTextInput as ComponentType<ComponentProps<typeof RealTextInput> & { leading?: unknown; }>;

// ---------------------------------------------------------------- buttons

type Look = "primary" | "secondary" | "critical-primary" | "critical-secondary" | "icon-only";

const RealButton = own<any>("button", ({ text, icon: Icon, variant, size, loading, disabled, ...props }) => (
    <VencordButton
        {...props}
        disabled={disabled || loading}
        size={variant === "icon-only" ? "iconOnly" : size === "md" ? "medium" : "small"}
        variant={{ "critical-primary": "dangerPrimary", "critical-secondary": "dangerSecondary", "icon-only": "none" }[variant] ?? variant}
    >
        {Icon && <Icon size="xs" />}{text}
    </VencordButton>
));

/** As wide as what it says, wherever it is put */
export const Button = ({ variant = "secondary", size = "sm", ...props }: {
    text: string;
    icon?: IconComponent;
    variant?: Look;
    size?: "sm" | "md";
    disabled?: boolean;
    loading?: boolean;
    onClick(): void;
}) => <div className={cl("button")}><RealButton variant={variant} size={size} {...props} /></div>;

/** Only an icon, with its name on hover. A click on it does not reach the row it is on */
export const IconButton = ({ icon, label, size = "sm", onClick }: { icon: IconComponent; label: string; size?: "xs" | "sm"; onClick(event: any): void; }) => (
    <Tooltip text={label}>
        {(props: any) => (
            <div className={cl("button")}>
                <RealButton
                    {...props}
                    icon={icon}
                    variant="icon-only"
                    size={size}
                    aria-label={label}
                    onClick={(event: any) => {
                        event.stopPropagation();
                        // The name goes away with the click
                        props.onClick?.(event);
                        onClick(event);
                    }}
                />
            </div>
        )}
    </Tooltip>
);

/** One that is only words */
export const TextButton = own<{ text: string; variant?: "primary" | "secondary"; textVariant?: string; onClick(): void; }>("textButton",
    ({ text, variant, textVariant, ...props }) => <VencordTextButton {...props} variant={variant}>{text}</VencordTextButton>);

// ---------------------------------------------------------------- picking

const RealSelect = own<any>("select", ({ label, description, options, value, disabled, onSelectionChange }) => (
    <Field label={label} description={description} layout="horizontal">
        <select value={value} disabled={disabled} onChange={event => onSelectionChange(event.currentTarget.value)}>
            {options.map((one: any) => <option key={one.id} value={one.value}>{one.label}</option>)}
        </select>
    </Field>
));

/** One out of a few, with its name in front. `options` are what each is, and what it is called */
export const SelectRow = <T extends string>({ options, onChange, ...props }: {
    label: string;
    description?: ReactNode;
    options: readonly (readonly [value: T, label: string])[];
    value: T;
    disabled?: boolean;
    onChange(value: NoInfer<T>): void;
}) => (
    <RealSelect
        {...props}
        layout="horizontal-responsive"
        fullWidth
        fitContent
        selectionMode="single"
        options={options.map(([value, label]) => ({ id: value, value, label }))}
        onSelectionChange={onChange}
    />
);

export interface ChipItem {
    id: string;
    label: string;
    icon?: IconComponent | { type: "avatar"; src: string; };
}

const RealChips = own<any>("chips", ({ items, label, selectedKeys, selectionMode, onSelectionChange, onRemove }) => (
    <div className={cl("chips")} role="group" aria-label={label}>
        {items.map(({ id, label }: ChipItem) => {
            const on = !!selectedKeys?.has(id);
            const next = new Set(selectionMode === "single" ? [] : selectedKeys);
            on ? next.delete(id) : next.add(id);
            return <button key={id} type="button" className={cl("chip", on ? "chip-on" : "")} aria-pressed={on} onClick={() => onRemove ? onRemove(new Set([id])) : onSelectionChange(next)}>{label}</button>;
        })}
    </div>
));

/** One out of a few, side by side */
export const Chips = <T extends string>({ label, items, picked, onPick }: { label: string; items: (ChipItem & { id: T; })[]; picked: T; onPick(id: NoInfer<T>): void; }) => (
    <RealChips
        label={label}
        items={items}
        variant="filter"
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={new Set([picked])}
        onSelectionChange={(ids: Set<T>) => [...ids].forEach(onPick)}
    />
);

/** Any number of them */
export const ManyChips = ({ label, items, picked, onPick }: { label: string; items: ChipItem[]; picked: string[]; onPick(ids: string[]): void; }) => (
    <RealChips
        label={label}
        items={items}
        variant="filter"
        selectionMode="multiple"
        selectedKeys={new Set(picked)}
        // Ctrl+A picks "all" of them
        onSelectionChange={(ids: Set<string> | "all") => onPick(ids === "all" ? items.map(({ id }) => id) : [...ids])}
    />
);
