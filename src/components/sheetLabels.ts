import type { SheetSummary } from '../state/library';

export function sheetLabel(sheet: Pick<SheetSummary, 'title'>): string {
  return sheet.title.trim() || 'Untitled Sheet';
}

/** "Just now", "5 minutes ago", "Yesterday", "3 days ago", or a date for anything older than a month. */
export function whenEdited(time: number, now = Date.now()): string {
  const seconds = Math.round((now - time) / 1000);
  if (seconds < 60) return 'Just now';
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return capitalize(format.format(-minutes, 'minute'));
  const hours = Math.round(minutes / 60);
  if (hours < 24) return capitalize(format.format(-hours, 'hour'));
  const days = Math.round(hours / 24);
  if (days < 30) return capitalize(format.format(-days, 'day'));
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
