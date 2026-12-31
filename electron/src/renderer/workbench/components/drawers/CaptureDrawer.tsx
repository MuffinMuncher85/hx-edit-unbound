// Renders the captures drawer for browsing and managing NAM captures.

import LibraryDrawer from "./LibraryDrawer";

/** Implements the `CaptureDrawer` helper in the capture drawer module. */
export default function CaptureDrawer(props: {
  data?: import("../../models").DrawerModel;
  actions?: import("../../WorkbenchFacade").WorkbenchActions;
}) {
  return <LibraryDrawer {...props} />;
}
