import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hasAnyAdminFeature } from '@/lib/custom-admin';
import { isSemester } from '@/lib/academic-periods';
import { findRecordedLessonForAssignment } from '@/lib/daily-lesson-match.mjs';

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !['ADMIN', 'CUSTOM_ADMIN'].includes(session.user.role) || !(await hasAnyAdminFeature(session.user, ['studentMarks', 'quizMarks', 'studentReports', 'planner', 'teacherProgress']))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }
  const academicYear = request.nextUrl.searchParams.get('academicYear')?.trim() ?? '';
  const semester = request.nextUrl.searchParams.get('semester') ?? '';
  const date = request.nextUrl.searchParams.get('date') ?? '';
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Choose a valid date.' }, { status: 400 });
    // The date filter is a school calendar date (Asia/Riyadh), not a UTC date.
    const start = new Date(`${date}T00:00:00+03:00`);
    const calendarDate = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(start.getTime()) || calendarDate.toISOString().slice(0, 10) !== date) return NextResponse.json({ error: 'Choose a valid date.' }, { status: 400 });
    const end = new Date(new Date(`${date}T00:00:00+03:00`).getTime() + 24 * 60 * 60 * 1000 - 1);
    const teachers = await prisma.user.findMany({
      where: { role: 'TEACHER', isActive: true },
      select: {
        id: true, name: true, username: true,
        classes: { select: { id: true, name: true, classSubjects: { select: { subjectId: true, subject: { select: { id: true, name: true } } } } } },
        classTeacherAssignments: { select: { class: { select: { id: true, name: true, classSubjects: { select: { subjectId: true, subject: { select: { id: true, name: true } } } } } } } },
        subjects: { select: { id: true, name: true } },
        subjectTeacherAssignments: { select: { subject: { select: { id: true, name: true } } } },
      },
    });
    const lessons = await prisma.lesson.findMany({ where: { date: { gte: start, lte: end } }, select: {
      teacherId: true, classId: true, subjectId: true, date: true, createdAt: true,
      teacher: { select: { name: true, username: true } },
      class: { select: { name: true } }, subject: { select: { name: true } },
    } });
    const dailyMap = new Map<string, { id: string; teacherId: string; teacherName: string; username: string; classId: string; className: string; subjectId: string; subjectName: string; expectedStudents: number; dailyProgress: { submitted: boolean; lastEditedAt: Date | null } }>();
    for (const teacher of teachers) {
      const assignedClasses = [...new Map([...teacher.classes, ...teacher.classTeacherAssignments.map(({ class: item }) => item)].map((item) => [item.id, item])).values()];
      const assignedSubjects = [...new Map([...teacher.subjects, ...teacher.subjectTeacherAssignments.map(({ subject }) => subject)].map((subject) => [subject.id, subject])).values()];
      for (const schoolClass of assignedClasses) {
        const classSubjects = [...new Map(schoolClass.classSubjects.map(({ subject }) => [subject.id, subject])).values()];
        const eligibleSubjects = classSubjects.length ? assignedSubjects.filter((subject) => classSubjects.some((item) => item.id === subject.id)) : assignedSubjects;
        for (const subject of eligibleSubjects) {
          const key = `${teacher.id}:${schoolClass.id}:${subject.id}`;
          const lesson = findRecordedLessonForAssignment(lessons, teacher.id, schoolClass.id, subject.id, start, end);
          dailyMap.set(key, { id: key, teacherId: teacher.id, teacherName: teacher.name, username: teacher.username, classId: schoolClass.id, className: schoolClass.name, subjectId: subject.id, subjectName: subject.name, expectedStudents: 0, dailyProgress: { submitted: Boolean(lesson), lastEditedAt: lesson?.createdAt ?? null } });
        }
      }
    }
    // Preserve saved lesson records if an assignment changed or was removed
    // after the lesson was entered.
    for (const lesson of lessons) {
      const key = `${lesson.teacherId}:${lesson.classId}:${lesson.subjectId}`;
      if (!dailyMap.has(key)) dailyMap.set(key, {
        id: key,
        teacherId: lesson.teacherId,
        teacherName: lesson.teacher.name,
        username: lesson.teacher.username,
        classId: lesson.classId,
        className: lesson.class.name,
        subjectId: lesson.subjectId,
        subjectName: lesson.subject.name,
        expectedStudents: 0,
        dailyProgress: { submitted: true, lastEditedAt: lesson.createdAt },
      });
    }
    return NextResponse.json({ rows: [...dailyMap.values()], date });
  }
  if (!academicYear || !isSemester(semester)) return NextResponse.json({ error: 'Choose an academic year and semester.' }, { status: 400 });

  const teachers = await prisma.user.findMany({
    where: { role: 'TEACHER', isActive: true }, orderBy: { name: 'asc' },
    include: {
      classes: { select: { id: true, name: true, students: { select: { id: true } }, classSubjects: { select: { subjectId: true, subject: { select: { id: true, name: true } } } } } },
      classTeacherAssignments: { include: { class: { select: { id: true, name: true, students: { select: { id: true } }, classSubjects: { select: { subjectId: true, subject: { select: { id: true, name: true } } } } } } } },
      subjects: { select: { id: true, name: true } },
      subjectTeacherAssignments: { include: { subject: { select: { id: true, name: true } } } },
    },
  });
  const [marks, quizzes, reports] = await Promise.all([
    prisma.managedStudentMark.findMany({ where: { academicYear, term: semester }, select: { classId: true, subjectId: true, studentId: true, participation: true, behavior: true, workingQuiz: true, project: true, finalExam: true, homework: true, classActivities: true, memorizing: true, oralTest: true, reading: true, extraMarks: true, updatedAt: true, updatedById: true, updatedBy: { select: { name: true } } } }),
    prisma.managedQuizMark.findMany({ where: { academicYear, term: semester }, select: { classId: true, subjectId: true, studentId: true, firstQuiz: true, secondQuiz: true, firstQuizAbsent: true, secondQuizAbsent: true, firstQuizUpdatedById: true, secondQuizUpdatedById: true, firstQuizUpdatedBy: { select: { name: true } }, secondQuizUpdatedBy: { select: { name: true } }, updatedAt: true, updatedById: true, updatedBy: { select: { name: true } } } }),
    prisma.studentReport.findMany({ where: { academicYear, semester }, select: { teacherId: true, subjectId: true, student: { select: { classId: true } }, reportType: true, status: true, updatedAt: true } }),
  ]);

  const pairKey = (classId: string, subjectId: string) => `${classId}:${subjectId}`;
  const rows = teachers.flatMap((teacher) => {
    const assignedClasses = [...new Map([...teacher.classes, ...teacher.classTeacherAssignments.map(({ class: item }) => item)].map((item) => [item.id, item])).values()];
    const assignedSubjects = new Map([...teacher.subjects, ...teacher.subjectTeacherAssignments.map(({ subject }) => subject)].map((item) => [item.id, item]));
    return assignedClasses.flatMap((schoolClass) => {
      const classSubjects = schoolClass.classSubjects.length ? schoolClass.classSubjects.map(({ subjectId, subject }) => ({ subjectId, subject })) : [...assignedSubjects.values()].map((subject) => ({ subjectId: subject.id, subject }));
      return classSubjects.filter(({ subjectId }) => assignedSubjects.has(subjectId)).map(({ subjectId, subject }) => {
        const key = pairKey(schoolClass.id, subjectId);
        const allMarkRows = marks.filter((item) => item.classId === schoolClass.id && item.subjectId === subjectId);
        const allQuizRows = quizzes.filter((item) => item.classId === schoolClass.id && item.subjectId === subjectId);
        // Shared class/subject tables only count as this teacher's submission
        // when the teacher is the recorded editor. Historical rows remain
        // visible as unknown attribution and are not credited to every assignee.
        const entered = (item: typeof allMarkRows[number], fields: string[]) => { let extra:Record<string,unknown>={};try{extra=JSON.parse(item.extraMarks)}catch{/* corrupt legacy data */} return fields.some((field)=>Number((item as unknown as Record<string,unknown>)[field]??extra[field]??0)>0); };
        const attributedMarkRows = allMarkRows.filter((item) => item.updatedById === teacher.id);
        const markRows = attributedMarkRows.filter((item)=>entered(item,['participation','behavior','workingQuiz','project','finalExam','homework','classActivities','memorizing','oralTest','reading']));
        // Each quiz field has its own editor. A later edit to Quiz 2 changes
        // the row's generic updatedById, but must not remove the original
        // Quiz 1 author from their submission count.
        const quizRows = allQuizRows;
        const quiz1Rows = quizRows.filter((item) => (item.firstQuizUpdatedById ?? (!item.firstQuizUpdatedById && !item.secondQuizUpdatedById ? item.updatedById : null)) === teacher.id && (item.firstQuiz > 0 || item.firstQuizAbsent));
        const quiz2Rows = quizRows.filter((item) => (item.secondQuizUpdatedById ?? (!item.firstQuizUpdatedById && !item.secondQuizUpdatedById ? item.updatedById : null)) === teacher.id && (item.secondQuiz > 0 || item.secondQuizAbsent));
        const homeworkRows = markRows.filter((item)=>entered(item,['homework','behavior']));
        const projectRows = markRows.filter((item)=>entered(item,['project']));
        const finalRows = attributedMarkRows.filter((item)=>{let extra:Record<string,unknown>={};try{extra=JSON.parse(item.extraMarks)}catch{/* ignore */}return Number(item.finalExam)>0||extra.__finalExamAbsent===true});
        const reportRows = reports.filter((item) => item.teacherId === teacher.id && item.student.classId === schoolClass.id && item.subjectId === subjectId && item.status !== 'Not Started');
        const uniqueStudents = (items: { studentId: string }[]) => new Set(items.map((item) => item.studentId)).size;
        const latest = (items: { updatedAt: Date; updatedBy?: { name: string } | null }[]) => items.reduce<{ at: Date; by: string | null } | null>((best, item) => !best || item.updatedAt > best.at ? { at: item.updatedAt, by: item.updatedBy?.name ?? null } : best, null);
        const latestMarks = latest(markRows);
        const latestQuiz1 = latest(quiz1Rows.map((item)=>({...item,updatedBy:item.firstQuizUpdatedBy??item.updatedBy})));
        const latestQuiz2 = latest(quiz2Rows.map((item)=>({...item,updatedBy:item.secondQuizUpdatedBy??item.updatedBy})));
        const latestHomework = latest(homeworkRows);
        const latestProject = latest(projectRows);
        const latestFinal = latest(finalRows);
        const latestReports = latest(reportRows);
        return {
          id: `${teacher.id}:${key}`, teacherId: teacher.id, teacherName: teacher.name, username: teacher.username,
          classId: schoolClass.id, className: schoolClass.name, subjectId, subjectName: subject.name,
          expectedStudents: schoolClass.students.length,
          historicalAttributionUnknown: [...allMarkRows, ...allQuizRows].some((item) => !item.updatedById),
          marks: { submitted: uniqueStudents(markRows), complete: schoolClass.students.length > 0 && uniqueStudents(markRows) >= schoolClass.students.length, lastEditedAt: latestMarks?.at ?? null, lastEditedBy: latestMarks?.by ?? null },
          homework: { submitted: uniqueStudents(homeworkRows), expected: schoolClass.students.length, complete: schoolClass.students.length > 0 && uniqueStudents(homeworkRows) >= schoolClass.students.length, lastEditedAt: latestHomework?.at ?? null, lastEditedBy: latestHomework?.by ?? null },
          project: { submitted: uniqueStudents(projectRows), expected: schoolClass.students.length, complete: schoolClass.students.length > 0 && uniqueStudents(projectRows) >= schoolClass.students.length, lastEditedAt: latestProject?.at ?? null, lastEditedBy: latestProject?.by ?? null },
          finalExam: { submitted: uniqueStudents(finalRows), expected: schoolClass.students.length, complete: schoolClass.students.length > 0 && uniqueStudents(finalRows) >= schoolClass.students.length, lastEditedAt: latestFinal?.at ?? null, lastEditedBy: latestFinal?.by ?? null },
          quiz1: { submitted: uniqueStudents(quiz1Rows), expected: schoolClass.students.length, complete: schoolClass.students.length > 0 && uniqueStudents(quiz1Rows) >= schoolClass.students.length, lastEditedAt: latestQuiz1?.at ?? null, lastEditedBy: latestQuiz1?.by ?? null },
          quiz2: { submitted: uniqueStudents(quiz2Rows), expected: schoolClass.students.length, complete: schoolClass.students.length > 0 && uniqueStudents(quiz2Rows) >= schoolClass.students.length, lastEditedAt: latestQuiz2?.at ?? null, lastEditedBy: latestQuiz2?.by ?? null },
          reports: { submitted: reportRows.length, expected: schoolClass.students.length * 2, complete: schoolClass.students.length > 0 && reportRows.length >= schoolClass.students.length * 2, lastEditedAt: latestReports?.at ?? null },
        };
      });
    });
  });
  return NextResponse.json({ rows, academicYear, semester });
}
