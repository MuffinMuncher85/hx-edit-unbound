// Renders the IR drawer for browsing and managing User IR slots.

import LibraryDrawer from "./LibraryDrawer";

/** Implements the `IrDrawer` helper in the IR drawer module. */
export default function IrDrawer(props: {
  data?: import("../../models").DrawerModel;
  actions?: import("../../WorkbenchFacade").WorkbenchActions;
}) {
  return <LibraryDrawer {...props} />;
}
