import LibraryDrawer from "./LibraryDrawer";

export default function CaptureDrawer(props: {
  data?: import("../../models").DrawerModel;
  actions?: import("../../WorkbenchFacade").WorkbenchActions;
}) {
  return <LibraryDrawer {...props} />;
}
