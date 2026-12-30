// Chats for the tests to try the message plugins on, and ways to look at what comes of it.

const EPOCH = 1420070400000;

/** Message n of a chat was sent n minutes after this. Its id says so, as Discord's do */
export const START = Date.UTC(2026, 9, 1);
export const at = n => START + Math.round(n * 60_000);
export const id = n => String(BigInt(at(n) - EPOCH) << 22n);

/** Which one an id is of, and which minute a time is */
export const minuteOf = time => (+new Date(time) - START) / 60_000;
export const numberOf = one => minuteOf(Number(BigInt(one) >> 22n) + EPOCH);
/** The id of something sent this many minutes from now */
export const soon = minutes => String(BigInt(Date.now() + minutes * 60_000 - EPOCH) << 22n);

export const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
export const messages = (from, to, more = () => ({})) => range(from, to).map(n => ({ id: id(n), content: `message ${n}`, author: { id: n % 2 ? "1" : "me", username: "somebody" }, ...more(n) }));

export const DM = "10", OTHER = "20";
export const DMS = [{ id: DM, with: "1", last: 2 }, { id: OTHER, with: "2", last: 1 }];

/** Elements as plain things that can be looked at */
export const elements = {
    createElement: (type, props, ...children) => ({ type, key: props?.key, props: { ...props, children: children.length > 1 ? children : children[0] } })
};
export const React = { cloneElement: (one, { key }) => ({ ...one, key }), useId: () => "id" };

// What the component being drawn has kept, which of it is next, and what it wants done once it is there
let kept = [], next = 0, effects = [];

/**
 * Draw every component in this, all the way down, each with what it has kept: `memory` has that
 * by where in the window it is. One of Discord's or Vencord's own is only a stand-in here, and
 * what is in it counts as drawn.
 */
function draw(one, memory, where = "") {
    if (Array.isArray(one)) return one.map((each, i) => draw(each, memory, `${where}/${each?.key ?? i}`));
    if (!one || typeof one !== "object") return one;

    let { children } = one.props;
    if (typeof one.type === "function") {
        [kept, next] = [memory[where] ??= [], 0];
        const drawn = one.type(one.props);
        if (typeof drawn !== "function") children = drawn;
    }
    return { ...one, inside: draw(children, memory, `${where}/`) };
}

/** Everything in something drawn, all the way down */
const within = one => !one || typeof one !== "object" ? [] : Array.isArray(one) ? one.flatMap(within) : [one, ...within(one.inside)];

/** What it says, all of it */
const textOf = one => Array.isArray(one) ? one.map(textOf).join(" ") : typeof one === "object" ? textOf(one?.inside) : ["string", "number"].includes(typeof one) ? String(one) : "";

/** The entries of ours in a right-click menu, as { label: what it does } */
export function menu(plugin, name, props) {
    const children = [];
    plugin.contextMenus[name](children, props);
    return Object.fromEntries(within(draw(children, {})).filter(({ props }) => props?.action).map(({ props }) => [props.label, props.action]));
}

/**
 * The windows plugins open. Give `modules` to a plugin as part of "@webpack/common". Each is drawn
 * again whenever it is looked at, with what was typed and picked in it kept.
 */
export function windows() {
    const open = [];

    const useRef = first => kept[next++] ??= { current: first };
    const modules = {
        useRef,
        useState(first) {
            const one = useRef();
            if (!("value" in one)) one.value = typeof first === "function" ? first() : first;
            return [one.value, to => void (one.value = typeof to === "function" ? to(one.value) : to)];
        },
        useEffect(run, wants) {
            const one = useRef({});
            if (one.wants && wants?.every((want, i) => want === one.wants[i])) return;
            one.wants = wants ?? [];
            effects.push(run);
        },
        useMemo: make => make(),
        useStateFromStores: (_, read) => read(),
        UserUtils: { getUser: () => Promise.reject(new Error("Nobody")) },
        openModal(make) {
            const memory = {};
            const one = make({ onClose: () => void open.splice(open.indexOf(shown), 1) });
            /** Drawn until it wants nothing more done */
            const drawn = () => {
                for (;;) {
                    effects = [];
                    const now = draw(one, memory);
                    if (!effects.length) return now;
                    for (const run of effects) run();
                }
            };
            const all = () => within(drawn());
            /** Everything to pick from in it: Discord's chips, a group for each */
            const chips = () => all().map(({ props }) => props).filter(({ items, onPick }) => items && onPick);
            const frame = () => all().find(({ props }) => props.actions).props;

            const shown = {
                get title() { return frame().title; },
                get error() { return frame().notice?.message ?? ""; },
                get text() { return textOf(drawn()); },
                get subtitle() { return frame().subtitle; },
                /** What is picked, by name, one of each group */
                get picked() { return chips().map(({ items, picked }) => items.find(({ id }) => id === picked)?.label); },
                pick(label) {
                    const group = chips().find(({ items }) => items.some(one => one.label === label));
                    group.onPick(group.items.find(one => one.label === label).id);
                },
                get buttons() { return frame().actions.map(({ text }) => text); },
                press: text => frame().actions.find(action => action.text === text).onClick(),
                /** What is in it with these on it. The same names as in the plugin's own code */
                find: props => all().find(one => Object.entries(props).every(([name, value]) => one.props[name] === value))?.props,
                /** The first with something of that name on it, whatever that says */
                with: name => all().find(one => name in one.props)?.props
            };
            open.push(shown);
        }
    };

    return { open, modules };
}
