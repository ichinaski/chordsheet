// Shared modal behaviour: focus goes in once on open and back where it was on close, Tab stays inside the
// card, and Escape closes it.

import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

// Track active modals so stacked dialogs (e.g., ConfirmDialog over mobile Settings) only let the topmost handle Escape/Tab.
const modalStack: symbol[] = [];

export function useModal(card: RefObject<HTMLElement | null>, first: RefObject<HTMLElement | null>, onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const token = Symbol('modal');
    modalStack.push(token);
    const previous = document.activeElement;
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== token) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
      } else if (e.key === 'Tab' && card.current) {
        const items = [...card.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
        if (items.length === 0) return;
        const start = items[0]!;
        const end = items[items.length - 1]!;
        if (e.shiftKey && (document.activeElement === start || !card.current.contains(document.activeElement))) {
          e.preventDefault();
          end.focus();
        } else if (!e.shiftKey && (document.activeElement === end || !card.current.contains(document.activeElement))) {
          e.preventDefault();
          start.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      const idx = modalStack.lastIndexOf(token);
      if (idx >= 0) modalStack.splice(idx, 1);
      window.removeEventListener('keydown', onKey);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [card, first]);
}
