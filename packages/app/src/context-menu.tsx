import { useLayoutEffect, useRef } from 'react';
import { WINDOWS_COMMANDS } from '@openchart/interact';

export interface ContextMenuCommand {
  readonly id: string;
  readonly label?: string;
}

/** Command groups are separated by dividers. */
export function ContextMenu({ x, y, groups, onSelect, onClose }: {
  readonly x: number;
  readonly y: number;
  readonly groups: readonly (readonly ContextMenuCommand[])[];
  readonly onSelect: (commandId: string) => void;
  readonly onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (menu === null) return;
    menu.showPopover();
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - height - 4))}px`;
    menu.querySelector('button')?.focus();
  }, [x, y]);

  return (
    <div
      ref={ref}
      popover="auto"
      role="menu"
      aria-label="Canvas actions"
      className="oc-context-menu"
      onToggle={(event) => { if (event.newState === 'closed') onClose(); }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        const buttons = [...event.currentTarget.querySelectorAll('button')];
        const index = buttons.findIndex((button) => button === window.document.activeElement);
        const next = event.key === 'ArrowDown' ? (index + 1) % buttons.length
          : event.key === 'ArrowUp' ? (index - 1 + buttons.length) % buttons.length
            : event.key === 'Home' ? 0
              : event.key === 'End' ? buttons.length - 1
                : undefined;
        if (next !== undefined) {
          event.preventDefault();
          buttons[next]?.focus();
        } else if (event.key === 'Tab') {
          event.preventDefault();
          event.currentTarget.hidePopover();
        }
      }}
    >
      {groups.filter((group) => group.length > 0).map((group) => (
        <div role="group" key={group[0]?.id}>
          {group.map(({ id, label }) => {
            const command = WINDOWS_COMMANDS.find((candidate) => candidate.id === id);
            return (
              <button type="button" role="menuitem" key={id} onClick={() => {
                ref.current?.hidePopover();
                onSelect(id);
              }}>
                <span>{label ?? command?.label ?? id}</span>
                <kbd>{command?.shortcuts[0]}</kbd>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
