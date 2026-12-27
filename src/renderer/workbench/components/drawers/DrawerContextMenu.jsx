import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const TRASH = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6M9 9v4M11 9v4"/></svg>';

function clampedPosition(x, y, rect) {
  return {
    left: Math.max(8, Math.min(x, innerWidth - rect.width - 8)),
    top: Math.max(8, Math.min(y, innerHeight - rect.height - 8)),
  };
}

export default function DrawerContextMenu({menu, onClose, onDelete}) {
  const ref = useRef(null);
  const [at, setAt] = useState({left: menu.x, top: menu.y});
  useLayoutEffect(() => {
    if (ref.current) setAt(clampedPosition(menu.x, menu.y, ref.current.getBoundingClientRect()));
  }, [menu]);
  useEffect(() => {
    const inside = event => ref.current && event.target instanceof Node && ref.current.contains(event.target);
    const outside = event => { if (!inside(event)) onClose(); };
    const escape = event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    addEventListener('pointerdown', outside, true);
    addEventListener('contextmenu', outside, true);
    addEventListener('keydown', escape, true);
    addEventListener('scroll', onClose, true);
    addEventListener('resize', onClose);
    addEventListener('blur', onClose);
    return () => {
      removeEventListener('pointerdown', outside, true);
      removeEventListener('contextmenu', outside, true);
      removeEventListener('keydown', escape, true);
      removeEventListener('scroll', onClose, true);
      removeEventListener('resize', onClose);
      removeEventListener('blur', onClose);
    };
  }, [onClose]);
  const note = menu.which === 'captures'
    ? 'Removes it from the Floor. The capture stays in the NAM library.'
    : 'Removes this IR from the Floor.';
  return createPortal(
    <div className="ctxmenu" ref={ref} role="menu" style={at}
      onContextMenu={event => event.preventDefault()}>
      <div className="cmhead"><b>{menu.name}</b><small>User IR slot {menu.item.slot}</small></div>
      <button className="cmdelete" role="menuitem" title={note}
        onClick={() => onDelete(menu)}>
        <span aria-hidden="true" dangerouslySetInnerHTML={{__html: TRASH}} />Delete
      </button>
      <div className="cmnote">{note}</div>
    </div>,
    document.body,
  );
}
