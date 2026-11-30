import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { resolveQuizAccess } from '@/lib/quiz-access';
import { isSemester } from '@/lib/academic-periods';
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

