export type DailyLesson = { teacherId: string; classId: string; subjectId: string; date: Date; createdAt: Date };
export function findRecordedLessonForAssignment<T extends DailyLesson>(lessons: T[], teacherId: string, classId: string, subjectId: string, start: Date, end: Date): T | null;
