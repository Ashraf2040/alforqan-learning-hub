import { prisma } from '@/lib/prisma';
import { defaultMarkColumns, maximaForSubject, type MarkColumn } from '@/lib/student-marks';
import { quizCalculation as calculateQuizMath } from '@/lib/quiz-math.mjs';

export type QuizLimits = { firstMax: number; secondMax: number };

export async function getQuizLimits(subjectId: string): Promise<QuizLimits> {
  const scheme = await prisma.managedQuizScheme.findUnique({ where: { subjectId }, select: { firstMax: true, secondMax: true } });
  return { firstMax: scheme?.firstMax ?? 10, secondMax: scheme?.secondMax ?? 10 };
}

export async function getSharedQuizTotal(subjectId: string, classId: string, academicYear: string, term: string): Promise<number | null> {
  const [specific, configured] = await Promise.all([
    prisma.managedQuizTotal.findUnique({ where: { classId_subjectId_academicYear_term: { classId, subjectId, academicYear, term } }, select: { total: true } }),
    prisma.managedQuizScheme.findUnique({ where: { subjectId }, select: { firstMax: true, secondMax: true } }),
  ]);
  // Keep reads consistent with the Quiz Marks setup control, which defaults
  // both quizzes to 10 when no subject maximum has ever been saved. Do not
  // persist this fallback during reads; the save route still validates it.
  return specific?.total ?? (configured ? Math.max(configured.firstMax, configured.secondMax) : 10);
}

/** Pick the single marks-table header that receives the normalized quiz average. */
export function withQuizAverageColumn(markColumns: MarkColumn[], subjectName: string): MarkColumn[] {
  const columns = markColumns.filter((column) => !isQuizField(column.field));
  let quizIndex = columns.findIndex((column) => column.field === 'workingQuiz');
  if (quizIndex < 0) quizIndex = columns.findIndex((column) => /\bquiz\b/i.test(column.label) || /اختبار/i.test(column.labelAr));
  if (quizIndex < 0) {
    const defaultQuiz = defaultMarkColumns(subjectName).find((column) => column.field === 'workingQuiz');
    const maximum = defaultQuiz?.max ?? maximaForSubject(subjectName).workingQuiz ?? 0;
    columns.push({ field: 'workingQuiz', label: 'Quiz', labelAr: 'الاختبار القصير', min: 1, max: maximum, readOnly: true, quizAverage: true });
    return columns;
  }
  columns[quizIndex] = { ...columns[quizIndex], readOnly: true, quizAverage: true };
  return columns;
}

/** Average entered quiz percentages and scale the result to the marks header maximum. */
export function calculateQuizAverage(first: number, second: number, limits: QuizLimits, headerMax: number, absent: { first?: boolean; second?: boolean } = {}) {
  if (headerMax <= 0) return 0;
  const result = quizCalculation(first, second, limits, headerMax, absent);
  return result.applied === null ? 0 : Math.max(0, Math.min(headerMax, result.applied));
}

export function quizCalculation(first: number, second: number, limits: QuizLimits, quizWeight: number, absent: { first?: boolean; second?: boolean } = {}) {
  return calculateQuizMath(first, second, Math.max(limits.firstMax, limits.secondMax), quizWeight, absent);
}

export function injectQuizAverage<T extends Record<string, unknown>>(values: T, columns: MarkColumn[], limits: QuizLimits, first: number, second: number, absent: { first?: boolean; second?: boolean } = {}) {
  const column = columns.find((item) => item.quizAverage);
  if (!column) return values;
  return { ...values, [column.field]: calculateQuizAverage(first, second, limits, column.max, absent) };
}

export function isQuizField(field: string) { return field === 'quiz1' || field === 'quiz2'; }
