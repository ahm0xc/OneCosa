import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface FloatingMenuProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  /** Optional viewport point (for example, a right-click position) when there is no anchor element. */
  anchorPoint?: { x: number; y: number } | null;
  onClose: () => void;
  children: ReactNode;
  align?: "start" | "end";
  placement?: "bottom" | "top";
  width?: number;
  ariaLabel: string;
  className?: string;
  closeOnScroll?: boolean;
  /** When placing above, keep the whole menu above this element (for example, the composer). */
  aboveElement?: HTMLElement | null;
  /** Receives focus when the menu is dismissed from the keyboard. Defaults to the anchor. */
  returnFocusEl?: HTMLElement | null;
}

interface MenuPosition {
  top: number;
  left: number;
}

/**
 * Menus are rendered in a portal with fixed positioning so they are never clipped by
 * scrolling columns or by the floating composer. They flip when there isn't enough room.
 */
export function FloatingMenu({
  open,
  anchorEl,
  anchorPoint = null,
  onClose,
  children,
  align = "start",
  placement = "bottom",
  width = 208,
  ariaLabel,
  className = "",
  closeOnScroll = true,
  aboveElement = null,
  returnFocusEl = null,
}: FloatingMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const place = useCallback(() => {
    const anchor = anchorEl;
    const menu = menuRef.current;
    if ((!anchor && !anchorPoint) || !menu) return;

    const anchorRect = anchor
      ? anchor.getBoundingClientRect()
      : { left: anchorPoint!.x, right: anchorPoint!.x, top: anchorPoint!.y, bottom: anchorPoint!.y };
    const menuRect = menu.getBoundingClientRect();
    const margin = 8;
    const gap = anchor ? 8 : 0;

    let left = align === "end" ? anchorRect.right - menuRect.width : anchorRect.left;
    left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - menuRect.width - margin));

    const topEdge =
      placement === "top" && aboveElement
        ? aboveElement.getBoundingClientRect().top
        : anchorRect.top;
    let top = placement === "top" ? topEdge - menuRect.height - gap : anchorRect.bottom + gap;
    if (placement === "bottom" && top + menuRect.height > window.innerHeight - margin) {
      top = anchorRect.top - menuRect.height - gap;
    }
    if (placement === "top" && top < margin) {
      top = anchorRect.bottom + gap;
    }
    top = Math.min(Math.max(margin, top), Math.max(margin, window.innerHeight - menuRect.height - margin));

    setPosition({ top, left });
  }, [anchorEl, anchorPoint, align, placement, aboveElement]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    place();
  }, [open, place, width]);

  useEffect(() => {
    if (!open || (!anchorEl && !anchorPoint)) return;

    const menu = menuRef.current;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menu?.contains(target) || anchorEl?.contains(target)) return;
      onCloseRef.current();
    };

    const focusableItems = () =>
      Array.from(
        menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
      );

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        (returnFocusEl ?? anchorEl)?.focus({ preventScroll: true });
        return;
      }

      if (event.key === "Tab") {
        onCloseRef.current();
        if (returnFocusEl) {
          event.preventDefault();
          returnFocusEl.focus({ preventScroll: true });
        }
        return;
      }

      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      if (!menu?.contains(document.activeElement)) return;

      const items = focusableItems();
      if (items.length === 0) return;
      event.preventDefault();
      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      let nextIndex = 0;

      if (event.key === "ArrowDown") nextIndex = (currentIndex + 1 + items.length) % items.length;
      else if (event.key === "ArrowUp") {
        nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
      } else if (event.key === "End") nextIndex = items.length - 1;

      items[nextIndex]?.focus({ preventScroll: false });
    };

    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && menu?.contains(event.target)) return;
      onCloseRef.current();
    };

    const handleResize = () => onCloseRef.current();

    // Listen on window capture so Escape closes only the menu, before a dialog behind it.
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    if (closeOnScroll) {
      window.addEventListener("scroll", handleScroll, true);
      window.addEventListener("resize", handleResize);
    }

    const frame = window.requestAnimationFrame(() => {
      const firstItem = menu?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
      firstItem?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
      if (closeOnScroll) {
        window.removeEventListener("scroll", handleScroll, true);
        window.removeEventListener("resize", handleResize);
      }
    };
  }, [open, anchorEl, anchorPoint, closeOnScroll, returnFocusEl]);

  if (!open || (!anchorEl && !anchorPoint)) return null;

  return createPortal(
    <div
      ref={menuRef}
      className={`floating-menu ${placement === "top" ? "is-top" : ""} ${className}`.trim()}
      role="menu"
      aria-label={ariaLabel}
      style={{
        width,
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        visibility: position ? "visible" : "hidden",
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
