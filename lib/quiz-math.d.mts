export type QuizCalculation = { average: number | null; roundedAverage: number | null; scaled: number | null; applied: number | null; incomplete: boolean };
export function quizCalculation(first: number, second: number, total: number, quizWeight: number, absent?: { first?: boolean; second?: boolean }): QuizCalculation;
