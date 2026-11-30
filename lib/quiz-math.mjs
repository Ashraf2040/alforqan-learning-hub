export function quizCalculation(first, second, total, quizWeight, absent = {}) {
  const attempts = [{ score: first, absent: absent.first }, { score: second, absent: absent.second }]
    .filter((attempt) => !attempt.absent && attempt.score > 0);
  if (!attempts.length) return { average: null, roundedAverage: null, scaled: null, applied: null, incomplete: Boolean(absent.first && absent.second) };
  const average = attempts.reduce((sum, attempt) => sum + attempt.score, 0) / attempts.length;
  const roundedAverage = Math.floor(average + 0.5);
  const scaled = total > 0 ? roundedAverage / total * quizWeight : null;
  return { average, roundedAverage, scaled, applied: scaled === null ? null : Math.floor(scaled + 0.5), incomplete: false };
}
