// The Focus look panel's header, scope tabs and footer.

import { tabDot } from "../../floor_packs/index";
import { FocusFloorChip } from "./FocusLookPacks";

interface LookPanelHeaderProps {
  floor: Record<string, unknown> | null;
  floorAsk: (doing: string, more?: Record<string, unknown>) => void;
  setLookTab: (tab: string) => void;
  closeLook: () => void;
}

/** Implements the `LookPanelHeader` helper in the focus look chrome module. */
export function LookPanelHeader({ floor, floorAsk, setLookTab, closeLook }: LookPanelHeaderProps) {
  return (
    <header>
      <h2>Look</h2>
      <FocusFloorChip id="lookChip" send={floorAsk} state={floor} onOpenPacks={() => setLookTab("packs")} />
      <button id="lookClose" onClick={closeLook}>
        Done
      </button>
    </header>
  );
}

const LOOK_TABS = [
  ["block", "This block"],
  ["preset", "This preset"],
  ["defaults", "Defaults"],
] as const;

interface LookScopeTabsProps {
  lookTab: string;
  floor: Record<string, unknown> | null;
  setLookTab: (tab: string) => void;
}

/** Implements the `LookScopeTabs` helper in the focus look chrome module. */
export function LookScopeTabs({ lookTab, floor, setLookTab }: LookScopeTabsProps) {
  return (
    <div className="scope" role="tablist">
      {LOOK_TABS.map(([tab, label]) => (
        <button key={tab} role="tab" data-tab={tab} aria-selected={lookTab === tab} onClick={() => setLookTab(tab)}>
          {label}
        </button>
      ))}
      <span className="div" />
      <button role="tab" data-tab="packs" aria-selected={lookTab === "packs"} onClick={() => setLookTab("packs")}>
        Art packs
        <span className="ap-tabdot" hidden={!tabDot(floor)} />
      </button>
    </div>
  );
}

/** Implements the `LookPanelFooter` helper in the focus look chrome module. */
export function LookPanelFooter({ note, ask }: { note: string; ask: (name: string, value?: unknown) => void }) {
  return (
    <footer>
      <p id="lookNote">{note}</p>
      <button className="save" id="lookSave" onClick={() => ask("lookSave")}>
        Save for the Floor
      </button>
    </footer>
  );
}
