/** Return the newest lesson recorded for the exact teacher/class/subject during the selected school day. */
export function findRecordedLessonForAssignment(lessons, teacherId, classId, subjectId, start, end) {
  return lessons
    .filter((lesson) => lesson.teacherId === teacherId
      && lesson.classId === classId
      && lesson.subjectId === subjectId
      && new Date(lesson.date) >= start
      && new Date(lesson.date) <= end)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] ?? null;
}
