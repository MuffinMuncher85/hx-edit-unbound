// Focus look panel pieces shared by its block, preset and defaults tabs.

import type { Dispatch } from "react";
import FallbackImage from "../../shared/components/FallbackImage";
import type { Block } from "../../../shared/types/preset";
import type { FocusAction, FocusCatalog, FocusLook } from "../models";

export interface SceneGridProps {
  catalog: FocusCatalog;
  view: FocusLook;
  now: string | null | undefined;
  pick: (name: string | null) => void;
  marked?: string | null;
  mark?: string;
  none?: string | null;
}

/** Implements the `SceneGrid` helper in the focus look parts module. */
export function SceneGrid({ catalog, view, now, pick, marked = null, mark = "Default", none = null }: SceneGridProps) {
  return (
    <div className="scenes">
      {none ? (
        <button className={now ? "" : "cur"} onClick={() => pick(null)}>
          <div className="none">{none}</div>
        </button>
      ) : null}
      {Object.entries(catalog.scenes || {}).map(([name, sc]) => (
        <button
          key={name}
          className={(name === now ? "cur" : "") + (name === marked ? " start" : "")}
          title={name === marked ? "Where these blocks start. Click to put it back." : undefined}
          onClick={() => pick(name)}
        >
          <img alt="" loading="lazy" src={view.sceneThumb(name)} />
          <span>{sc.name}</span>
          {name === marked ? <i>{mark}</i> : null}
        </button>
      ))}
    </div>
  );
}

/** Implements the `LookHeading` helper in the focus look parts module. */
export function LookHeading({
  text,
  note,
  action,
}: {
  text: string;
  note?: string | null;
  action?: [string, () => void] | null;
}) {
  return (
    <h3>
      {text}
      {note ? <small>{note}</small> : null}
      {action ? <button onClick={action[1]}>{action[0]}</button> : null}
    </h3>
  );
}

export interface LookBlockPartProps {
  catalog: FocusCatalog;
  view: FocusLook;
  block: Block;
  lookPart: string;
  dispatch: Dispatch<FocusAction>;
}

/** Implements the `ScenePartButton` helper in the focus look parts module. */
export function ScenePartButton({ catalog, view, block, lookPart, dispatch }: LookBlockPartProps) {
  const from = view.sceneOf(block);
  return (
    <button
      className={from.from === "own" ? "changed" : ""}
      aria-selected={lookPart === "scene"}
      onClick={() => dispatch({ type: "look-part", part: "scene" })}
    >
      <img className="bg" alt="" src={view.sceneThumb(from.name) || undefined} />
      <span>
        <b>Background</b>
        <small>{from.name ? catalog.scenes?.[from.name]?.name || "" : ""}</small>
      </span>
    </button>
  );
}

/** Implements the `PicturePartButton` helper in the focus look parts module. */
export function PicturePartButton({ catalog, view, block, lookPart, dispatch }: LookBlockPartProps) {
  const m = view.model(block),
    taken = view.capture(block),
    given = view.givenPicture(block);
  const pictureMap = catalog.pictures || {};
  return (
    <button
      className={given ? "changed" : ""}
      aria-selected={lookPart === "picture"}
      onClick={() => dispatch({ type: "look-part", part: "picture" })}
    >
      <FallbackImage urls={view.pictures(block)} small alt="" />
      <span>
        <b>Picture</b>
        <small>{given ? pictureMap[given]?.name : taken ? taken.name : m.name}</small>
      </span>
    </button>
  );
}
