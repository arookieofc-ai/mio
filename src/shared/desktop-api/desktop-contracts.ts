// Keep the flat public type when composing fields from multiple contracts.
export type Merged<T> = { [K in keyof T]: T[K] }

/** Register a desktop event handler and return its unsubscribe function. */
export type OnDesktopEvent<Payload> = (callback: (event: Payload) => void) => () => void

export type OnDesktopSignal = (callback: () => void) => () => void
