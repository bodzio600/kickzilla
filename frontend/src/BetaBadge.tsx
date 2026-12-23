import { useEffect, useRef, useState } from "react";
import "./beta-badge.css";

export function BetaBadge() {
  const [open, setOpen] = useState(false);
  const badge = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!badge.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div className="beta-badge" ref={badge}
      onPointerEnter={e => { if (e.pointerType === "mouse") setOpen(true); }}
      onPointerLeave={e => { if (e.pointerType === "mouse") setOpen(false); }}>
      <button type="button" aria-describedby="beta-info"
        onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setOpen(true); }}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}>
        <span>BETA</span>
      </button>
      <div role="tooltip" id="beta-info" hidden={!open}>
        Chat bot and Follow bot aren’t available yet.
      </div>
    </div>
  );
}
