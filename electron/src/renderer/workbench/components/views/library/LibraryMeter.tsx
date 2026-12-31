// The shared "n of 128 slots used" meter for both library tabs.

/** Renders the shared capture and IR slot-usage meter. */
export default function LibraryMeter({ captures, irs, caption }: { captures: number; irs: number; caption: string }) {
  const used = captures + irs;
  return (
    <div className="slots">
      <b>{used} of 128 slots used</b>
      <u>
        <i style={{ width: (100 * captures) / 128 + "%" }} />
        <s style={{ width: (100 * irs) / 128 + "%" }} />
      </u>
      <span>
        <i className="key" style={{ background: "#b070e0" }} />
        {captures} captures <i className="key" style={{ background: "#f23091" }} />
        {irs} IRs
      </span>
      <span>{caption}</span>
    </div>
  );
}
