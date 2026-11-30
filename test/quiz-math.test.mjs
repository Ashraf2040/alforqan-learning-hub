import test from 'node:test';
import assert from 'node:assert/strict';
import { quizCalculation } from '../lib/quiz-math.mjs';

test('averages then rounds half-up before scaling and applying', () => {
  assert.deepEqual(quizCalculation(8, 9, 10, 15), { average: 8.5, roundedAverage: 9, scaled: 13.5, applied: 14, incomplete: false });
  assert.deepEqual(quizCalculation(8, 6, 10, 15), { average: 7, roundedAverage: 7, scaled: 10.5, applied: 11, incomplete: false });
  assert.equal(quizCalculation(16, 18, 20, 15).applied, 13);
  assert.equal(quizCalculation(10, 10, 10, 15).applied, 15);
});

test('uses the live Quiz weight and excludes an absent quiz', () => {
  assert.deepEqual(quizCalculation(8, 0, 10, 20, { second: true }), { average: 8, roundedAverage: 8, scaled: 16, applied: 16, incomplete: false });
  assert.equal(quizCalculation(9, 8, 10, 20).applied, 18);
  assert.equal(quizCalculation(0, 0, 10, 15, { first: true, second: true }).incomplete, true);
});
