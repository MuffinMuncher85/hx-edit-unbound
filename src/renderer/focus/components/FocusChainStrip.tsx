// Renders the compact block strip used to navigate the signal chain in Focus Mode.

import { traceRender } from "../../shared/dev/renderTrace";
import { memo } from "react";
import type { CSSProperties } from "react";
import FallbackImage from "../../shared/components/FallbackImage";
import { useFocusRuntime, useFocusStore } from "../FocusContext";
import { useFocusLook } from "../hooks/useFocusLook";

/** Implements the `FocusChainStrip` helper in the focus chain strip module. */
function FocusChainStrip() {
  traceRender("FocusChainStrip");
  const { ask } = useFocusRuntime();
  const catalog = useFocusStore((s) => s.catalog);
  const presetState = useFocusStore((s) => s.state);
  const look = useFocusLook();
  if (!catalog || !presetState) return null;
  const now = look.current();
  const groups = look.ordered();
  return (
    <nav className="chain" id="chain" aria-label="Signal chain">
      {groups.map((group, index) => (
        <span key={index} style={{ display: "contents" }}>
          {index ? <span className="mark">DSP 2</span> : null}
          <div className="run">
            {group.map((b) => {
              const m = look.model(b),
                taken = look.capture(b);
              const Split = b.id === "split" || b.id === "join";
              const className =
                "blk" +
                (b === now ? " sel" : "") +
                (b.enabled ? "" : " off") +
                (b.path === 1 && /^block/.test(b.id) ? " low" : "");
              const content = (
                <>
                  <span className="pic">
                    <FallbackImage urls={look.pictures(b)} small alt="" />
                  </span>
                  <span className="nm">{taken ? taken.name : m.name}</span>
                </>
              );
              const title = m.name + (taken ? ", " + taken.name : "") + (b.enabled ? "" : " (bypassed)");
              const style = { "--c": (m.tint || []).join(" ") };
              return Split ? (
                <div key={b.dsp + b.id} className={className} style={style as CSSProperties} title={title}>
                  {content}
                </div>
              ) : (
                <button
                  key={b.dsp + b.id}
                  className={className}
                  style={style as CSSProperties}
                  title={title}
                  onClick={() => ask("select", { dsp: b.dsp, id: b.id })}
                >
                  {content}
                </button>
              );
            })}
          </div>
        </span>
      ))}
    </nav>
  );
}

/** Memoized so a Focus header update does not redraw the chain strip. */
export default memo(FocusChainStrip);
