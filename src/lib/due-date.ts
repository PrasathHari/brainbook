export interface DueDateStatus {
  label: string;
  isOverdue: boolean;
  isToday: boolean;
  isBreaching: boolean; // Due today or overdue
}

export function getDueDateStatus(
  dateInput: Date | string | null | undefined
): DueDateStatus | null {
  if (!dateInput) return null;

  const target =
    typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)
      ? new Date(`${dateInput}T12:00:00`)
      : new Date(dateInput);
  const now = new Date();

  const targetDateOnly = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  );
  const nowDateOnly = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );

  const diffTime = targetDateOnly.getTime() - nowDateOnly.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return {
      label: 'Due Today',
      isOverdue: false,
      isToday: true,
      isBreaching: true,
    };
  }
  if (diffDays === 1) {
    return {
      label: 'Due Tomorrow',
      isOverdue: false,
      isToday: false,
      isBreaching: false,
    };
  }
  if (diffDays < 0) {
    return {
      label: `Overdue (${target.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })})`,
      isOverdue: true,
      isToday: false,
      isBreaching: true,
    };
  }
  return {
    label: `Due ${target.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    })}`,
    isOverdue: false,
    isToday: false,
    isBreaching: false,
  };
}
