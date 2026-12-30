// Renders the application menu button and recursive menu entries for layouts, views, and commands.

import { traceRender } from "../../../shared/dev/renderTrace";
import { useWorkbenchRuntime, useWorkbenchStore } from "../../WorkbenchContext";

const TICK =
  '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 7.5l3 3 6-7"/></svg>';

interface MenuItemModel {
  id?: string;
  words: string;
  note?: string;
  switch?: boolean;
  on?: boolean;
}

/** Implements the `MenuItem` helper in the app menu module. */
function MenuItem({ item, onClick }: { item: MenuItemModel; onClick: () => void }) {
  return (
    <button onClick={onClick}>
      <span>
        {item.words}
        {item.note ? <small>{item.note}</small> : null}
      </span>
      {item.switch ? <i className={"sw" + (item.on ? " on" : "")} /> : null}
    </button>
  );
}

/** Implements the `AppMenu` helper in the app menu module. */
export default function AppMenu() {
  traceRender("AppMenu");
  const { actions } = useWorkbenchRuntime();
  const menu = useWorkbenchStore((state) => state.appMenu);
  if (!menu) return <div className="drop menu" id="menu" hidden />;
  return (
    <div className="drop menu lay4" id="menu">
      <h6>Layout</h6>
      {menu.layouts.map((card) => (
        <button
          key={card.name}
          className={"lay" + (card.on ? " on" : "")}
          aria-pressed={card.on}
          disabled={!card.ready}
          onClick={() => actions.menuLayout(card.name)}
        >
          <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: card.thumb }} />
          <span>
            <b>
              {card.label}
              {card.tag ? <em>{card.tag}</em> : null}
              {!card.ready ? <em>later</em> : null}
            </b>
            <small>{card.words}</small>
          </span>
          {card.on ? <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: TICK }} /> : <i />}
        </button>
      ))}
      <p className="same">
        Every layout has the same tools and does the same things. Focus Mode is the same from all of them.
      </p>
      {menu.menuRow ? (
        <>
          <hr />
          <MenuItem
            item={{
              id: "menuBar",
              words: "Show HX Edit's menu bar",
              note: "File, Edit, Snapshots, Window, Help, Devices",
              switch: true,
              on: menu.menuBar,
            }}
            onClick={() => actions.menuItem("menuBar")}
          />
        </>
      ) : null}
      <hr />
      <MenuItem
        item={{
          id: "realNames",
          words: "Real gear names",
          note: "Amps and effects by the gear they model. Applies the next time you start the editor.",
          switch: true,
          on: menu.realNames,
        }}
        onClick={() => actions.menuItem("realNames")}
      />
      <hr />
      <MenuItem
        item={{ id: "toneKey", words: "TONE3000 key", note: "Change or remove the saved publishable key" }}
        onClick={() => actions.menuItem("toneKey")}
      />
      <MenuItem
        item={{
          id: "checkSlots",
          words: menu.checkLabel,
          note: "Read every slot back from the Floor, ignoring what this PC remembers",
        }}
        onClick={() => actions.menuItem("checkSlots")}
      />
    </div>
  );
}
