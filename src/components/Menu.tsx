// A dropdown under a toolbar button: closes on Escape, a click outside or a choice; arrow keys move between
// items, and focus goes back to the button on close.

import React, { useEffect, useRef } from 'react';
import { ExternalLink } from 'lucide-react';

interface MenuProps {
  anchor: DOMRect;
  align: 'left' | 'right';
  width: number;
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}

export function Menu({ anchor, align, width, label, onClose, children }: MenuProps): React.ReactElement {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const previous = document.activeElement;
    const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? [])];
    items()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        close.current();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const list = items();
        if (list.length === 0) return;
        const at = list.indexOf(document.activeElement as HTMLElement);
        const next =
          e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
        list[next]!.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  const effectiveWidth = Math.min(width, Math.max(0, window.innerWidth - 16));
  const maxOffset = Math.max(8, window.innerWidth - effectiveWidth - 8);
  const position: React.CSSProperties =
    align === 'left'
      ? { left: Math.min(maxOffset, Math.max(8, anchor.left)) }
      : { right: Math.min(maxOffset, Math.max(8, window.innerWidth - anchor.right)) };
  return (
    <>
      <div className="popover-backdrop" onClick={onClose} />
      <div ref={menu} className="menu" role="menu" aria-label={label} style={{ top: anchor.bottom + 6, width, ...position }}>
        {children}
      </div>
    </>
  );
}

interface MenuItemProps {
  icon?: React.ReactNode;
  label: string;
  /** A second line under the label. */
  detail?: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
  qa?: string;
}

export function MenuItem({ icon, label, detail, shortcut, disabled, onSelect, qa }: MenuItemProps): React.ReactElement {
  return (
    <button className={`menu-item ${detail ? 'menu-item-rich' : ''}`} role="menuitem" disabled={disabled} onClick={onSelect} data-qa={qa}>
      {icon && <span className="menu-item-icon">{icon}</span>}
      <span className="menu-item-body">
        <span className="menu-item-label">{label}</span>
        {detail && <span className="menu-item-detail">{detail}</span>}
      </span>
      {shortcut && <span className="menu-item-kbd">{shortcut}</span>}
    </button>
  );
}

interface MenuLinkProps {
  icon?: React.ReactNode;
  label: string;
  href: string;
  title?: string;
  onSelect: () => void;
}

export function MenuLink({ icon, label, href, title, onSelect }: MenuLinkProps): React.ReactElement {
  return (
    <a
      className="menu-item menu-link"
      role="menuitem"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      onClick={() => window.setTimeout(onSelect, 0)}
    >
      {icon && <span className="menu-item-icon">{icon}</span>}
      <span className="menu-item-body">
        <span className="menu-item-label">{label}</span>
      </span>
      <ExternalLink size={11} className="menu-item-ext" aria-hidden="true" />
    </a>
  );
}

export function MenuSeparator(): React.ReactElement {
  return <div className="menu-sep" role="separator" />;
}

export function MenuSection({ children }: { children: React.ReactNode }): React.ReactElement {
  return <div className="menu-section">{children}</div>;
}
