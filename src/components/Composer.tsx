import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { formatShortDate } from "../lib/dates";
import { DateField } from "./DateField";

interface ComposerProps {
  today: string;
  onCreateTask: (input: { title: string; dueDate: string | null }) => void;
  focusKey: number;
}

export function Composer({ today, onCreateTask, focusKey }: ComposerProps) {
  const [title, setTitle] = useState("");
  const [taskDate, setTaskDate] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusKey === 0) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [focusKey]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    onCreateTask({ title: trimmed, dueDate: taskDate });
    setTitle("");
    setTaskDate(null);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && event.nativeEvent.isComposing) {
      event.preventDefault();
    }
  };

  const hasValue = title.trim().length > 0;

  return (
    <form
      className="composer"
      aria-label="Add a task"
      onSubmit={handleSubmit}
      noValidate
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          inputRef.current?.focus();
        }
      }}
    >
      <div className="composer-grid">
        <input
          ref={inputRef}
          className="composer-input"
          type="text"
          value={title}
          onChange={(event) => setTitle(event.currentTarget.value)}
          onKeyDown={handleInputKeyDown}
          placeholder="What needs doing?"
          aria-label="Task title"
          maxLength={180}
          autoComplete="off"
          autoCapitalize="sentences"
          spellCheck
        />

        <div className="composer-options">
          <DateField
            value={taskDate}
            onChange={setTaskDate}
            today={today}
            label={taskDate ? formatShortDate(taskDate, today) : "Any date"}
            emptyLabel="Any date"
            ariaLabel="Due date for new task"
            variant="icon"
          />
        </div>

        <button type="submit" className="composer-create" disabled={!hasValue}>
          Create
        </button>
      </div>
    </form>
  );
}
