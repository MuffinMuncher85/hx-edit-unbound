// The two transient page notices: the sticky note that waits for OK and the short toast.

export interface NoticeSenders {
  stickyNote(words: unknown): void;
  toast(words: unknown): void;
}

export interface NoticeWriters {
  showToast(text: string): void;
  setSticky(text: string): void;
}

/** Creates the notice senders on top of the typed overlay slice writers. */
export function createNoticeSenders(writers: NoticeWriters): NoticeSenders {
  return {
    // A word that stays on screen until OK (the launcher no longer shows a box of its own for the Workbench's session):
    // a Clear that did not happen, what a preview left behind. A newer word replaces it.
    stickyNote: (words) => {
      const text = String(words || "").trim();
      if (!text) return;
      writers.setSticky(text);
    },
    // The Floor did not say which firmware it runs this launch (options.firmwareNotice, workbench.firmware_notice):
    // one line until its OK. Not a ".sticky": a docked tool's window need not step aside for it (topMenuOpen).
    toast: (words) => {
      const text = String(words || "").trim();
      if (text) writers.showToast(text);
    },
  };
}
