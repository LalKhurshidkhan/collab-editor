import type { SyntheticEvent } from 'react';

interface RoomTitleProps {
  title: string;
  isEditable: boolean;
  onRename: (title: string) => void;
}

/** The room name. Editors can click it and type; it saves on Enter or when they leave it. */
export function RoomTitle({ title, isEditable, onRename }: RoomTitleProps) {
  if (!isEditable) {
    return <h1 className="room-title">{title}</h1>;
  }

  function save(event: SyntheticEvent<HTMLInputElement>): void {
    const newTitle = event.currentTarget.value.trim();
    if (newTitle && newTitle !== title) {
      onRename(newTitle);
    } else {
      event.currentTarget.value = title;
    }
  }

  return (
    <input
      key={title} // Start again with the new name when somebody else changes it.
      className="room-title"
      aria-label="Room name"
      defaultValue={title}
      maxLength={100}
      onBlur={save}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
    />
  );
}
