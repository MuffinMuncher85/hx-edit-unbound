// Picker dialog for choosing the picture associated with a model or capture.

import { Fragment } from "react";
import { createPortal } from "react-dom";
import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";
import type { LibraryState } from "../../../shared/types/library";
import type { Catalog } from "../../../shared/types/catalog";
import FallbackImage from "../../shared/components/FallbackImage";

interface PictureGroup {
  label: string;
  ids: string[];
  uploaded?: boolean;
}

/** Implements the `pictureUrls` helper in the workbench picture picker module. */
function pictureUrls(library: LibraryState | null, catalog: Catalog | null, ident: string | undefined): string[] {
  if (!ident) return [];
  const pictures = library?.pictures as Record<string, string> | undefined;
  if (pictures && pictures[ident]) return [pictures[ident]];
  const captures = catalog?.captures as { pictures?: string[] } | undefined;
  const patterns = captures?.pictures || [];
  return patterns.map((url) => url.replace("{icon}", encodeURIComponent(ident)));
}

// The picture picker over the NAM library. It replaces a body-appended modal, so it uses a body
// portal and resolves its choices through the same `library` and `choose` asks.
export default function WorkbenchPicturePicker() {
  const { store, ask, confirm } = useWorkbenchRuntime();
  const row = useWorkbenchStore((state) => state.picturePicker);
  const library = useWorkbenchStore((state) => state.server.library);
  const catalog = useWorkbenchStore((state) => state.server.catalog);
  if (!row) return null;
  /** Implements the `close` operation. */
  const close = (): void => {
    store.getState().setPicturePicker(null);
  };
  /** Implements the `libAsk` helper in the workbench picture picker module. */
  const libAsk = (doing: string, value: unknown): void => ask("library", { do: doing, id: row.id, value });
  const groups = ((library && library.groups) || []) as PictureGroup[];
  return createPortal(
    <div
      className="modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="wide">
        <div className="lkrow">
          <b style={{ fontSize: 16 }}>Picture for {row.name}</b>
          <span style={{ flex: 1 }} />
          <button
            className="btn"
            title="A picture of your own from this PC (made 256 px; kept in the library)"
            onClick={() => {
              close();
              ask("choose", { kind: "picture", id: row.id });
            }}
          >
            Upload a picture…
          </button>
          <button
            className="btn"
            title="The picture picked from its name and kind"
            onClick={() => {
              close();
              libAsk("icon", "");
            }}
          >
            Automatic
          </button>
          <button className="btn" onClick={close}>
            Cancel
          </button>
        </div>
        <div className="picks">
          {groups.map((group, index) => (
            <Fragment key={index}>
              <h6>{group.label}</h6>
              <div className="grid">
                {group.ids.map((ident) => (
                  <button
                    key={ident}
                    title={ident}
                    className={ident === row.icon && row.iconChosen ? "on" : ""}
                    onClick={() => {
                      close();
                      libAsk("icon", ident);
                    }}
                  >
                    <FallbackImage urls={pictureUrls(library, catalog, ident)} small loading="lazy" alt="" />
                    {group.uploaded ? (
                      <i
                        title="Delete this uploaded picture (captures using it go back to their automatic one)"
                        onClick={async (event) => {
                          event.stopPropagation();
                          close();
                          if (
                            await confirm(
                              "Delete this uploaded picture? Captures that use it go back to their automatic picture.",
                              "Delete",
                            )
                          ) {
                            ask("library", { do: "iconDelete", id: null, value: ident });
                          }
                        }}
                      >
                        ×
                      </i>
                    ) : null}
                  </button>
                ))}
              </div>
            </Fragment>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
