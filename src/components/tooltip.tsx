import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

let closeCurrentTooltip: (() => void) | null = null;

interface TooltipProps {
  label: string;
  children: ReactNode;
}

/**
 * Zero-delay tooltip. It opens immediately on hover or keyboard focus, measures its content
 * before paint, and is portaled so title-bar strips can scroll without clipping it.
 */
export function Tooltip({ label, children }: TooltipProps) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const hideRef = useRef<() => void>(() => {});
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const hide = () => {
    setAnchorRect(null);
    setCoords(null);
    if (closeCurrentTooltip === hideRef.current) closeCurrentTooltip = null;
  };
  hideRef.current = hide;

  const show = () => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    closeCurrentTooltip?.();
    closeCurrentTooltip = hideRef.current;
    setAnchorRect(rect);
  };

  useLayoutEffect(() => {
    if (!anchorRect) return;
    const tooltip = tooltipRef.current;
    if (!tooltip) return;

    const width = tooltip.offsetWidth;
    const left = Math.min(
      Math.max(anchorRect.left + anchorRect.width / 2 - width / 2, 8),
      window.innerWidth - width - 8,
    );
    setCoords({ top: anchorRect.bottom + 8, left });
  }, [anchorRect]);

  useEffect(() => {
    if (!anchorRect) return;

    const close = () => {
      setAnchorRect(null);
      setCoords(null);
      if (closeCurrentTooltip === hideRef.current) closeCurrentTooltip = null;
    };

    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [anchorRect]);

  useEffect(() => {
    return () => {
      if (closeCurrentTooltip === hideRef.current) closeCurrentTooltip = null;
    };
  }, []);

  return (
    <>
      <span
        ref={anchorRef}
        className="tooltip-anchor"
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={(event) => {
          if (event.target instanceof HTMLElement && event.target.matches(":focus-visible")) {
            show();
          }
        }}
        onBlur={hide}
        onPointerDown={hide}
      >
        {children}
      </span>
      {anchorRect
        ? createPortal(
            <div
              ref={tooltipRef}
              className="tooltip"
              role="tooltip"
              style={{
                top: coords?.top ?? 0,
                left: coords?.left ?? 0,
                visibility: coords ? "visible" : "hidden",
              }}
            >
              {label}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
