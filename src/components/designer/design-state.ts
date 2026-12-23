import { useCallback, useReducer } from "react";

export * from "./design-types";
import type { Design } from "./design-types";

interface History {
  past: Design[];
  present: Design;
  future: Design[];
}

type Updater = (design: Design) => Design;
type Action =
  | { type: "commit"; update: Updater }
  | { type: "replace"; update: Updater }
  | { type: "undo" }
  | { type: "redo" };

function reducer(state: History, action: Action): History {
  switch (action.type) {
    case "commit":
      return {
        past: [...state.past.slice(-49), state.present],
        present: action.update(state.present),
        future: [],
      };
    case "replace":
      return { ...state, present: action.update(state.present) };
    case "undo": {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future] };
    }
    case "redo": {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return { past: [...state.past, state.present], present: next, future: rest };
    }
  }
}

export function useDesign(initial: Design) {
  const [state, dispatch] = useReducer(reducer, { past: [], present: initial, future: [] });
  /** Apply a change as one undo step. */
  const commit = useCallback((update: Updater) => dispatch({ type: "commit", update }), []);
  /** Apply a change without adding an undo step (the rest of a drag). */
  const replace = useCallback((update: Updater) => dispatch({ type: "replace", update }), []);
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);
  return {
    design: state.present,
    commit,
    replace,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
