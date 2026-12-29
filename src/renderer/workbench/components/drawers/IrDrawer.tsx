import LibraryDrawer from "./LibraryDrawer";

export default function IrDrawer(props: {
  data?: import("../../models").DrawerModel;
  actions?: import("../../WorkbenchFacade").WorkbenchActions;
}) {
  return <LibraryDrawer {...props} />;
}
