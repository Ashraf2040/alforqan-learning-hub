import test from 'node:test';
import assert from 'node:assert/strict';
import { findRecordedLessonForAssignment } from '../lib/daily-lesson-match.mjs';

test('one recorded lesson today marks exactly one assigned teacher as done', () => {
  const start = new Date('2026-11-22T21:00:00.000Z'); // 2026-11-23 at midnight in Riyadh
  const end = new Date('2026-11-23T20:59:59.999Z');
  const assignments = [
    { teacherId: 'teacher-a', classId: 'class-a', subjectId: 'science' },
    { teacherId: 'teacher-b', classId: 'class-b', subjectId: 'math' },
    { teacherId: 'teacher-c', classId: 'class-c', subjectId: 'english' },
  ];
  const lessons = [
    { ...assignments[0], date: '2026-11-23T10:00:00.000Z', createdAt: '2026-11-23T10:02:00.000Z' },
    { ...assignments[1], date: '2026-11-22T10:00:00.000Z', createdAt: '2026-11-22T10:02:00.000Z' },
    { ...assignments[2], classId: 'other-class', date: '2026-11-23T10:00:00.000Z', createdAt: '2026-11-23T10:02:00.000Z' },
  ];
  const done = new Set(assignments.filter((item) => findRecordedLessonForAssignment(lessons, item.teacherId, item.classId, item.subjectId, start, end)).map((item) => item.teacherId));
  assert.deepEqual([...done], ['teacher-a']);
});
