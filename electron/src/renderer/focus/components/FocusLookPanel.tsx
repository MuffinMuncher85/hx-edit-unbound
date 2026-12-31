// Renders the Focus look settings panel for scenes, pictures, and Floor look choices.

import { traceRender } from "../../shared/dev/renderTrace";
import { useCallback, useEffect, useRef } from "react";
import FallbackImage from "../../shared/components/FallbackImage";
import type { FocusPicture } from "../models";
import { useFocusRuntime, useFocusStore } from "../FocusContext";
import { useFocusLookPanelState } from "../hooks/useFocusLookPanelState";
import { useFocusLook } from "../hooks/useFocusLook";
import { LookPanelFooter, LookPanelHeader, LookScopeTabs } from "./FocusLookChrome";
import { FocusArtPacksView } from "./FocusLookPacks";
import { LookHeading, PicturePartButton, SceneGrid, ScenePartButton } from "./FocusLookParts";

/** Implements the `FocusLookPanel` helper in the focus look panel module. */
export default function FocusLookPanel() {
  traceRender("FocusLookPanel");
  const { store, ask } = useFocusRuntime();
  const catalog = useFocusStore((s) => s.catalog);
  const settings = useFocusStore((s) => s.look);
  const { lookOpen, lookTab, lookPart, lookKind, lookFind } = useFocusLookPanelState();
  const floor = useFocusStore((s) => s.floor);
  const view = useFocusLook();
  const block = view.current();
  const pane = useRef<HTMLDivElement | null>(null);
  const floorAsk = useCallback(
    (doing: string, more?: Record<string, unknown>) => ask("floor", { do: doing, ...(more || {}) }),
    [ask],
  );
  const presetKey = view.presetKey();
  const mine = view.presetLook();
  const note =
    presetKey && mine
      ? "This preset's look shows here, and on the Floor once HX Edit closes."
      : "Save writes the defaults to the file the Floor reads at its next picture update.";
  const at = `${lookTab}|${presetKey}|${block ? block.dsp + ":" + block.id : ""}`;
  const prevAt = useRef(at);
  useEffect(() => {
    if (!pane.current || prevAt.current === at) return;
    prevAt.current = at;
    pane.current.scrollTop = 0;
  }, [at]);

  if (!catalog) return null;
  /** Implements the `change` helper in the focus look panel module. */
  const change = (more: Record<string, unknown>): void => {
    if (!block) return;
    ask("look", { scope: "block", preset: view.presetRef(), key: view.blockKey(block), ...more });
  };

  /** Implements the `blockTab` helper in the focus look panel module. */
  const blockTab = () => {
    if (!block || !presetKey) {
      return (
        <p className="lead">
          {block ? "HX Edit has not said which preset this is yet." : "Select a block above to change its look."}
        </p>
      );
    }
    const m = view.model(block),
      taken = view.capture(block),
      from = view.sceneOf(block);
    const under = (mine && view.usable(mine.scene)) || view.defaultScene(block);
    const given = view.givenPicture(block),
      shownId = given || view.ownPictureId(block);
    const pictureMap: Record<string, FocusPicture> = catalog.pictures || {};
    const allPics = Object.entries(pictureMap);
    const query = String(lookFind || "")
      .trim()
      .toLowerCase();
    const group = view.isNam(block) ? "NAM" : m.category;
    const pictureList = (query ? allPics : allPics.filter(([id, p]) => p.group === group || id === shownId)).slice(
      0,
      80,
    );
    return (
      <>
        <p className="who">
          {taken ? taken.name : m.name}
          <span>in {view.presetTitle()}</span>
        </p>
        <p className="lead">Only this block, only in this preset. Everything else keeps its look.</p>
        <div className="parts">
          <ScenePartButton
            catalog={catalog}
            view={view}
            block={block}
            lookPart={lookPart}
            setLookPart={(part) => store.getState().setLookPart(part)}
          />
          <PicturePartButton
            catalog={catalog}
            view={view}
            block={block}
            lookPart={lookPart}
            setLookPart={(part) => store.getState().setLookPart(part)}
          />
        </div>
        {lookPart === "scene" ? (
          <>
            <LookHeading
              text="Background"
              note={
                from.from === "own"
                  ? "chosen for this block"
                  : from.from === "preset"
                    ? "from this preset"
                    : "the " + (m.category || "block") + " default"
              }
              action={
                from.from === "own"
                  ? [mine && mine.scene ? "Use the preset's" : "Use the default", () => change({ scene: null })]
                  : null
              }
            />
            <SceneGrid
              catalog={catalog}
              view={view}
              now={from.name}
              pick={(name) => change({ scene: name })}
              marked={under}
              mark={mine && view.usable(mine.scene) ? "Preset" : "Default"}
            />
          </>
        ) : (
          <>
            <LookHeading
              text="Picture"
              note={given ? "chosen for this block" : taken ? "the capture's own picture" : "the model's own picture"}
              action={given ? ["Use its own", () => change({ picture: null })] : null}
            />
            <input
              type="search"
              placeholder="Search the pictures"
              value={lookFind}
              onChange={(event) => store.getState().setLookFind(event.target.value)}
            />
            <div className="pics">
              {pictureList.map(([id, p]) => (
                <button
                  key={id}
                  className={id === shownId ? "cur" : ""}
                  title={p.name}
                  onClick={() => change({ picture: id === view.ownPictureId(block) ? null : id })}
                >
                  <FallbackImage urls={p.urls || []} small loading="lazy" alt="" />
                </button>
              ))}
              {!pictureList.length ? <p className="lead">Nothing matches that search.</p> : null}
            </div>
          </>
        )}
      </>
    );
  };

  /** Implements the `presetTab` helper in the focus look panel module. */
  const presetTab = () => {
    if (!presetKey) return <p className="lead">HX Edit has not said which preset this is yet.</p>;
    const kept = view.keptLook();
    const whole = mine && view.usable(mine.scene);
    return (
      <>
        <p className="who">{view.presetTitle()}</p>
        {kept && !mine ? (
          <p className="lead">
            A look was saved at this number for "{kept.name}".{" "}
            <button onClick={() => ask("look", { scope: "preset", preset: view.presetRef(), adopt: true })}>
              Use it for this preset
            </button>
          </p>
        ) : null}
        <p className="lead">This preset only. A block with a look of its own keeps it.</p>
        <LookHeading text="Background" />
        <div className="cats">
          <button
            className={whole ? "changed" : ""}
            aria-expanded={lookKind === "preset"}
            onClick={() => store.getState().setLookKind(lookKind === "preset" ? null : "preset")}
          >
            <span>Whole preset</span>
            <img
              alt=""
              src={whole ? view.sceneThumb(whole) : undefined}
              style={whole ? undefined : { visibility: "hidden" }}
            />
            <span>{whole ? catalog.scenes?.[whole]?.name : "By kind of block"}</span>
          </button>
          {lookKind === "preset" ? (
            <SceneGrid
              catalog={catalog}
              view={view}
              now={whole}
              none="By kind of block"
              pick={(name) => ask("look", { scope: "preset", preset: view.presetRef(), scene: name })}
            />
          ) : null}
        </div>
        <LookHeading text="Blocks in this preset" />
        <div className="blocks">
          {view
            .ordered()
            .flat()
            .filter((item) => item.id !== "split" && item.id !== "join")
            .map((item) => {
              const m = view.model(item),
                taken = view.capture(item),
                from = view.sceneOf(item);
              return (
                <button
                  key={item.dsp + "|" + item.id}
                  className={(item === block ? "cur" : "") + (from.from !== "default" ? " changed" : "")}
                  title="Change this block's look"
                  onClick={() => {
                    store.getState().setLookTab("block");
                    store.getState().setLookPart("scene");
                    ask("select", { dsp: item.dsp, id: item.id });
                  }}
                >
                  <FallbackImage urls={view.pictures(item)} small className="g" />
                  <span>
                    <b>{taken ? taken.name : m.name}</b>
                    <small>{view.kindOf(item) || "Block"}</small>
                  </span>
                  <img className="bg" alt="" loading="lazy" src={view.sceneThumb(from.name) || undefined} />
                  <span
                    className={"tag " + from.from}
                    title={
                      "Its background: " +
                      (from.from === "own"
                        ? "chosen for this block"
                        : from.from === "preset"
                          ? "this preset's"
                          : "the default for its kind")
                    }
                  >
                    {from.from === "own" ? "Its own" : from.from === "preset" ? "Preset" : "Default"}
                  </span>
                  <svg
                    viewBox="0 0 8 12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M1.5 1.5 6 6l-4.5 4.5" />
                  </svg>
                </button>
              );
            })}
        </div>
        {mine ? (
          <button
            className="linkish"
            onClick={() => ask("look", { scope: "preset", preset: view.presetRef(), clear: true })}
          >
            Put this preset back on the defaults
          </button>
        ) : null}
      </>
    );
  };

  /** Implements the `defaultsTab` helper in the focus look panel module. */
  const defaultsTab = () => {
    if (!settings) return null;
    let moved = 0;
    const rows = view.defaultScenes().map(([key, label]) => {
      const assign = settings.assign || {};
      const factory = settings.factory || {};
      const now =
        key === "default"
          ? view.usable(assign.default)
          : view.usable(assign.category?.[key]) || view.usable(assign.default);
      const starting = key === "default" ? factory.default : factory.category?.[key];
      const changed = !!view.usable(starting) && now !== starting;
      if (changed) moved++;
      return { key, label, now, starting, changed };
    });
    return (
      <>
        <p className="lead">
          What every preset starts from: one background for each kind of block. The Floor look page edits the same
          choices.
        </p>
        <div className="cats">
          {rows.map((row) => (
            <span key={row.key} style={{ display: "contents" }}>
              <button
                className={row.changed ? "changed" : ""}
                aria-expanded={lookKind === row.key}
                title={
                  row.changed
                    ? "Changed from " +
                      (row.starting ? catalog.scenes?.[row.starting]?.name : "") +
                      ". Click to choose."
                    : ""
                }
                onClick={() => store.getState().setLookKind(lookKind === row.key ? null : row.key)}
              >
                <span>{row.label}</span>
                <img alt="" loading="lazy" src={view.sceneThumb(row.now) || undefined} />
                <span>{row.now ? catalog.scenes?.[row.now]?.name : ""}</span>
              </button>
              {lookKind === row.key ? (
                <SceneGrid
                  catalog={catalog}
                  view={view}
                  now={row.now}
                  marked={row.starting}
                  pick={(name) => ask("look", { scope: "default", category: row.key, scene: name })}
                />
              ) : null}
            </span>
          ))}
        </div>
        <LookHeading text="Capture pictures" />
        <p className="lead">
          A NAM capture's picture is chosen on its row in the NAM library. It is the same in every preset unless a
          preset gives that capture another.
        </p>
        {moved ? (
          <button className="linkish" onClick={() => ask("look", { scope: "default", reset: true })}>
            Put every default back
          </button>
        ) : null}
      </>
    );
  };

  const tabBody =
    lookTab === "block" ? (
      blockTab()
    ) : lookTab === "preset" ? (
      presetTab()
    ) : lookTab === "packs" ? (
      <FocusArtPacksView send={floorAsk} state={floor} />
    ) : (
      defaultsTab()
    );

  return (
    <aside
      className={"look" + (lookOpen ? " open" : "") + (lookTab === "packs" ? " packs" : "")}
      id="look"
      aria-label="Change look"
      inert={!lookOpen}
    >
      <LookPanelHeader
        floor={floor}
        floorAsk={floorAsk}
        setLookTab={(tab) => store.getState().setLookTab(tab)}
        closeLook={() => store.getState().closeLook()}
      />
      <LookScopeTabs lookTab={lookTab} floor={floor} setLookTab={(tab) => store.getState().setLookTab(tab)} />
      <div className="pane" id="lookPane" ref={pane}>
        {lookOpen ? tabBody : null}
      </div>
      <LookPanelFooter note={note} ask={ask} />
    </aside>
  );
}
