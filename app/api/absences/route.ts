import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { resolveQuizAccess } from '@/lib/quiz-access';
import { isSemester } from '@/lib/academic-periods';
import { getEffectiveMarkScheme, resolveClassGradeId } from '@/lib/managed-mark-schemes';
import { calculateQuizAverage, getSharedQuizTotal, withQuizAverageColumn } from '@/lib/managed-quiz-marks';
import { emptyMarkValues, MARK_FIELDS } from '@/lib/student-marks';
import { hasAdminFeature } from '@/lib/custom-admin';
import { isTeacherSectionEnabled } from '@/lib/teacher-sections';

async function accessFor(request: NextRequest, user: { id: string; role: string }) {
  const q = request.nextUrl.searchParams;
  const teacherId = user.role === 'ADMIN' || user.role === 'CUSTOM_ADMIN' ? q.get('teacherId') ?? '' : user.id;
  const classId = q.get('classId') ?? '', subjectId = q.get('subjectId') ?? '';
  const academicYear = q.get('academicYear')?.trim() ?? '', semester = q.get('semester') ?? '';
  if (!teacherId || !classId || !subjectId || !academicYear || !isSemester(semester)) return null;
  const access = await resolveQuizAccess(user.role, user.id, teacherId, classId, subjectId);
  return access ? { ...access, classId, subjectId, academicYear, semester } : null;
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !['ADMIN', 'TEACHER', 'CUSTOM_ADMIN'].includes(session.user.role)
    || (session.user.role === 'CUSTOM_ADMIN' && !(await hasAdminFeature(session.user, 'studentMarks')))
    || (session.user.role === 'TEACHER' && !(await isTeacherSectionEnabled('absentMarking')))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  const access = await accessFor(request, session.user);
  if (!access) return NextResponse.json({ error: 'Choose an assigned teacher, class, subject, year, and term.' }, { status: 400 });
  const [quizzes, marks] = await Promise.all([
    prisma.managedQuizMark.findMany({ where: { classId: access.classId, subjectId: access.subjectId, academicYear: access.academicYear, term: access.semester }, include: { updatedBy: { select: { name: true } } } }),
    prisma.managedStudentMark.findMany({ where: { classId: access.classId, subjectId: access.subjectId, academicYear: access.academicYear, term: access.semester }, include: { updatedBy: { select: { name: true } } } }),
  ]);
  const quizByStudent = new Map(quizzes.map((row) => [row.studentId, row]));
  const markByStudent = new Map(marks.map((row) => [row.studentId, row]));
  return NextResponse.json({ students: access.schoolClass.students.map((student) => {
    const quiz = quizByStudent.get(student.id), mark = markByStudent.get(student.id);
    let extra: Record<string, unknown> = {};
    try { extra = mark ? JSON.parse(mark.extraMarks) as Record<string, unknown> : {}; } catch { /* ignore invalid legacy JSON */ }
    const latestQuiz=quiz?.updatedAt,latestMark=mark?.updatedAt;const quizIsLatest=Boolean(latestQuiz&&(!latestMark||latestQuiz>latestMark));
    return { ...student, quiz1Absent: quiz?.firstQuizAbsent ?? false, quiz2Absent: quiz?.secondQuizAbsent ?? false, finalExamAbsent: extra.__finalExamAbsent === true, updatedAt: quizIsLatest?latestQuiz:latestMark??latestQuiz??null, updatedBy: quizIsLatest?quiz?.updatedBy?.name??null:mark?.updatedBy?.name??quiz?.updatedBy?.name??null };
  }) });
}

export async function PUT(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !['ADMIN', 'TEACHER', 'CUSTOM_ADMIN'].includes(session.user.role)
    || (session.user.role === 'CUSTOM_ADMIN' && !(await hasAdminFeature(session.user, 'studentMarks')))
    || (session.user.role === 'TEACHER' && !(await isTeacherSectionEnabled('absentMarking')))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  const body = await request.json();
  const requestUrl = new URL(request.url);
  requestUrl.searchParams.set('teacherId', String(body.teacherId ?? (session.user.role === 'TEACHER' ? session.user.id : '')));
  requestUrl.searchParams.set('classId', String(body.classId ?? ''));
  requestUrl.searchParams.set('subjectId', String(body.subjectId ?? ''));
  requestUrl.searchParams.set('academicYear', String(body.academicYear ?? ''));
  requestUrl.searchParams.set('semester', String(body.semester ?? ''));
  const access = await accessFor(new NextRequest(requestUrl), session.user);
  if (!access) return NextResponse.json({ error: 'Choose an assigned teacher, class, subject, year, and term.' }, { status: 400 });
  const rows = Array.isArray(body.students) ? body.students as { studentId?: unknown; quiz1Absent?: unknown; quiz2Absent?: unknown; finalExamAbsent?: unknown }[] : [];
  const expected = new Set(access.schoolClass.students.map((student) => student.id));
  if (rows.length !== expected.size || new Set(rows.map((row) => String(row.studentId ?? ''))).size !== expected.size || rows.some((row) => !expected.has(String(row.studentId ?? '')))) return NextResponse.json({ error: 'Student list changed. Reload the class.' }, { status: 409 });
  const gradeId = await resolveClassGradeId(access.schoolClass.name, null);
  const [scheme, sharedTotal, currentMarks, quizMarks] = await Promise.all([
    getEffectiveMarkScheme(access.subjectId, access.subject.name, gradeId, access.classId),
    getSharedQuizTotal(access.subjectId, access.classId, access.academicYear, access.semester),
    prisma.managedStudentMark.findMany({ where: { classId: access.classId, subjectId: access.subjectId, academicYear: access.academicYear, term: access.semester } }),
    prisma.managedQuizMark.findMany({ where: { classId: access.classId, subjectId: access.subjectId, academicYear: access.academicYear, term: access.semester } }),
  ]);
  const columns = withQuizAverageColumn(scheme.columns, access.subject.name);
  const currentByStudent = new Map(currentMarks.map((mark) => [mark.studentId, mark]));
  const quizByStudent = new Map(quizMarks.map((mark) => [mark.studentId, mark]));
  const changedRows = rows.filter((row) => {
    const quiz = quizByStudent.get(String(row.studentId));
    const mark = currentByStudent.get(String(row.studentId));
    let prior: Record<string, unknown> = {}; try { prior = mark ? JSON.parse(mark.extraMarks) as Record<string, unknown> : {}; } catch { /* ignore corrupt legacy JSON */ }
    return Boolean(quiz ? quiz.firstQuizAbsent !== (row.quiz1Absent === true) || quiz.secondQuizAbsent !== (row.quiz2Absent === true) : row.quiz1Absent === true || row.quiz2Absent === true) || (prior.__finalExamAbsent === true) !== (row.finalExamAbsent === true);
  });
  await prisma.$transaction(changedRows.flatMap((row) => {
    const studentId = String(row.studentId);
    const key = { studentId, classId: access.classId, subjectId: access.subjectId, academicYear: access.academicYear, term: access.semester };
    const quiz = quizByStudent.get(studentId);
    const current = currentByStudent.get(studentId);
    let extra: Record<string, unknown> = {};
    try { extra = current ? JSON.parse(current.extraMarks) as Record<string, unknown> : {}; } catch { extra = {}; }
    extra.__finalExamAbsent = row.finalExamAbsent === true;
    const quizChanged = quiz ? quiz.firstQuizAbsent !== (row.quiz1Absent === true) || quiz.secondQuizAbsent !== (row.quiz2Absent === true) : row.quiz1Absent === true || row.quiz2Absent === true;
    const quizUpdate = quizChanged ? prisma.managedQuizMark.upsert({
      where: { studentId_classId_subjectId_academicYear_term: key },
      create: { ...key, firstQuiz: 0, secondQuiz: 0, firstQuizAbsent: row.quiz1Absent === true, secondQuizAbsent: row.quiz2Absent === true, updatedById: session.user.id },
      update: { firstQuizAbsent: row.quiz1Absent === true, secondQuizAbsent: row.quiz2Absent === true, updatedById: session.user.id },
    }) : null;
    const markValues = { ...emptyMarkValues(), ...(current ?? {}) };
    const totalMarks = columns.reduce((sum, column) => {
      if (column.field === 'finalExam' && row.finalExamAbsent === true) return sum;
      if (column.quizAverage) return sum + calculateQuizAverage(quiz?.firstQuiz ?? 0, quiz?.secondQuiz ?? 0, { firstMax: sharedTotal ?? 0, secondMax: sharedTotal ?? 0 }, column.max, { first: row.quiz1Absent === true, second: row.quiz2Absent === true });
      return sum + ((MARK_FIELDS as readonly string[]).includes(column.field) ? Number(markValues[column.field as keyof typeof markValues] ?? 0) : Number(extra[column.field] ?? 0));
    }, 0);
    const finalChanged = (current ? (() => { try { return (JSON.parse(current.extraMarks) as Record<string, unknown>).__finalExamAbsent === true; } catch { return false; } })() : false) !== (row.finalExamAbsent === true);
    const markUpdate = finalChanged ? prisma.managedStudentMark.upsert({
      where: { studentId_classId_subjectId_academicYear_term: key },
      create: { ...key, ...emptyMarkValues(), totalMarks, extraMarks: JSON.stringify(extra), updatedById: session.user.id },
      update: { totalMarks, extraMarks: JSON.stringify(extra), updatedById: session.user.id },
    }) : current ? prisma.managedStudentMark.update({ where: { id: current.id }, data: { totalMarks } }) : null;
    return [quizUpdate, markUpdate].filter((operation): operation is NonNullable<typeof operation> => operation !== null);
  }));
  return NextResponse.json({ ok: true, saved: changedRows.length });
}
