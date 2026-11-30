const schoolNameCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Compare school grade and class labels naturally (2A before 10A). */
export function compareSchoolNames(a: string, b: string): number {
  return schoolNameCollator.compare(a.trim(), b.trim());
}

export function sortBySchoolName<T extends { name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => compareSchoolNames(a.name, b.name));
}

export function gradeNumberFromLabel(value: string): number | null {
  const match = value.match(/\d+/)?.[0];
  return match ? Number(match) : null;
}
