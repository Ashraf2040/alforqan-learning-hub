import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { emptyMarkValues, MARK_FIELDS, type MarkColumn, type MarkField } from '@/lib/student-marks';
import { getEffectiveMarkScheme, resolveClassGradeId } from '@/lib/managed-mark-schemes';
import { calculateQuizAverage, getSharedQuizTotal, injectQuizAverage, isQuizField, withQuizAverageColumn } from '@/lib/managed-quiz-marks';
import { isSemester } from '@/lib/academic-periods';
import { canTeacherEditMarks } from '@/lib/mark-submission-policy';
import { hasAdminFeature } from '@/lib/custom-admin';


async function resolveAccess(role: string, sessionUserId: string, teacherId: string, classId: string, subjectId: string) {
  const teacher = await prisma.user.findFirst({
    where: { id: teacherId, role: 'TEACHER' },
    include: { classes: { select: { id: true } }, classTeacherAssignments: { select: { classId: true } }, subjects: { select: { id: true } }, subjectTeacherAssignments: { select: { subjectId: true } } },
  });
  if (!teacher || (role !== 'ADMIN' && role !== 'CUSTOM_ADMIN' && teacher.id !== sessionUserId)) return null;
  const classIds = new Set([...teacher.classes.map(({ id }) => id), ...teacher.classTeacherAssignments.map(({ classId: id }) => id)]);
  const subjectIds = new Set([...teacher.subjects.map(({ id }) => id), ...teacher.subjectTeacherAssignments.map(({ subjectId: id }) => id)]);
  if (!classIds.has(classId) || !subjectIds.has(subjectId)) return null;
  const [schoolClass, subject] = await Promise.all([
    prisma.class.findUnique({ where: { id: classId }, select: { id: true, name: true, gradeId: true, students: { orderBy: { name: 'asc' }, select: { id: true, name: true } } } }),
    prisma.subject.findUnique({ where: { id: subjectId }, select: { id: true, name: true } }),
  ]);
  if (!schoolClass || !subject) return null;
  const gradeId = await resolveClassGradeId(schoolClass.name, schoolClass.gradeId);
  return { teacher, schoolClass: { ...schoolClass, gradeId }, subject };
}

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !['ADMIN', 'TEACHER', 'CUSTOM_ADMIN'].includes(session.user.role) || (session.user.role === 'CUSTOM_ADMIN' && !(await hasAdminFeature(session.user, 'studentMarks')))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  const adminAccess = session.user.role === 'ADMIN' || session.user.role === 'CUSTOM_ADMIN';
  const query = request.nextUrl.searchParams;
  const teacherId = adminAccess ? (query.get('teacherId') ?? '') : session.user.id;
  const classId = query.get('classId') ?? '';
  const subjectId = query.get('subjectId') ?? '';
  const academicYear = query.get('academicYear')?.trim() ?? '';
  const semester = query.get('semester') ?? '';
  if (!teacherId || !classId || !subjectId || !academicYear || !isSemester(semester)) return NextResponse.json({ error: 'Choose the teacher, class, subject, academic year, and semester.' }, { status: 400 });
  const access = await resolveAccess(session.user.role, session.user.id, teacherId, classId, subjectId);
  if (!access) return NextResponse.json({ error: 'Choose a class and subject assigned to this teacher.' }, { status: 403 });
  const [records, quizRecords, students, scheme, quizTotal] = await Promise.all([
    prisma.managedStudentMark.findMany({ where: { classId, subjectId, academicYear, term: semester }, include: { updatedBy: { select: { name: true } } } }),
    prisma.managedQuizMark.findMany({ where: { classId, subjectId, academicYear, term: semester }, include: { updatedBy: { select: { name: true } } } }),
    Promise.resolve(access.schoolClass.students),
    getEffectiveMarkScheme(subjectId, access.subject.name, access.schoolClass.gradeId, classId),
    getSharedQuizTotal(subjectId, classId, academicYear, semester),
  ]);
  if (scheme.resolvedScope === 'defaults') return NextResponse.json({ error: 'Mark Setup is not configured for this class and subject.' }, { status: 400 });
  if (quizTotal === null && scheme.columns.some((column) => column.quizAverage || column.field === 'workingQuiz')) return NextResponse.json({ error: 'Quiz total is not configured.' }, { status: 400 });
  const quizLimits = { firstMax: quizTotal ?? 0, secondMax: quizTotal ?? 0 };
  const columns = withQuizAverageColumn(scheme.columns, access.subject.name);
  const byStudent = new Map(records.map((record) => [record.studentId, record]));
  const quizByStudent = new Map(quizRecords.map((record) => [record.studentId, record]));
  const latestEdit = [...records, ...quizRecords].reduce<(typeof records[number] | typeof quizRecords[number]) | null>((latest, record) => !latest || record.updatedAt > latest.updatedAt ? record : latest, null);
  return NextResponse.json({
    className: access.schoolClass.name,
    subjectName: access.subject.name,
    columns,
    quizTotal,
    resolvedScope: scheme.resolvedScope,
    schemeUpdatedAt: scheme.updatedAt,
    schemeUpdatedBy: scheme.updatedBy,
    quizWeight: columns.find((column) => column.quizAverage)?.max ?? null,
    lastEditedBy: latestEdit?.updatedBy?.name ?? null,
    lastEditedAt: latestEdit?.updatedAt ?? null,
    students: students.map((student) => {
      const record = byStudent.get(student.id);
      const quiz = quizByStudent.get(student.id);
      let extra: Record<string, unknown> = {};
      try { extra = record ? JSON.parse(record.extraMarks) as Record<string, unknown> : {}; } catch { extra = {}; }
      const mark = injectQuizAverage({ ...emptyMarkValues(), ...(record ?? {}), ...extra, totalMarks: record?.totalMarks ?? 0 }, columns, quizLimits, quiz?.firstQuiz ?? 0, quiz?.secondQuiz ?? 0, { first: quiz?.firstQuizAbsent, second: quiz?.secondQuizAbsent });
      const incomplete = extra.__finalExamAbsent === true || Boolean(quiz?.firstQuizAbsent && quiz?.secondQuizAbsent);
      return { id: student.id, name: student.name, quiz1Absent: quiz?.firstQuizAbsent ?? false, quiz2Absent: quiz?.secondQuizAbsent ?? false, finalExamAbsent: extra.__finalExamAbsent === true, incomplete, mark };
    }),
  });
}

export async function PUT(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !['ADMIN', 'TEACHER', 'CUSTOM_ADMIN'].includes(session.user.role) || (session.user.role === 'CUSTOM_ADMIN' && !(await hasAdminFeature(session.user, 'studentMarks')))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  const adminAccess = session.user.role === 'ADMIN' || session.user.role === 'CUSTOM_ADMIN';
  try {
    const body = await request.json();
    const teacherId = adminAccess ? String(body.teacherId ?? '') : session.user.id;
    const classId = String(body.classId ?? '');
    const subjectId = String(body.subjectId ?? '');
    const academicYear = String(body.academicYear ?? '').trim();
    const semester = String(body.semester ?? '');
    if (!teacherId || !classId || !subjectId || !academicYear || !isSemester(semester) || !Array.isArray(body.students)) return NextResponse.json({ error: 'Choose all filters and include student marks.' }, { status: 400 });
    const access = await resolveAccess(session.user.role, session.user.id, teacherId, classId, subjectId);
    if (!access) return NextResponse.json({ error: 'Choose a class and subject assigned to this teacher.' }, { status: 403 });
    if (session.user.role === 'TEACHER' && !(await canTeacherEditMarks(session.user.id)).canEdit) return NextResponse.json({ error: 'The mark entry deadline has passed. You can view marks but cannot edit them.' }, { status: 403 });
    const scheme = await getEffectiveMarkScheme(subjectId, access.subject.name, access.schoolClass.gradeId, classId);
    const columns = withQuizAverageColumn(scheme.columns, access.subject.name);
    const studentIds = new Set(access.schoolClass.students.map(({ id }) => id));
    const columnByField = new Map(columns.map((column) => [column.field, column]));
    const items = body.students as unknown[];
    const submittedStudentIds = items.map((item) => item && typeof item === 'object' ? String((item as { studentId?: unknown }).studentId ?? '') : '');
    if (items.length !== studentIds.size || new Set(submittedStudentIds).size !== studentIds.size || submittedStudentIds.some((id) => !studentIds.has(id))) return NextResponse.json({ error: 'Student list changed. Reload the class before saving.' }, { status: 409 });
    const writes = items.map((item) => {
      const raw = item as { studentId: string; values?: Record<string, unknown>; finalExamAbsent?: unknown };
      const values = emptyMarkValues();
      const extraValues: Record<string, number | boolean> = {};
      for (const field of MARK_FIELDS) {
        const column = columnByField.get(field);
        if (!column) { values[field] = 0; continue; }
        values[field] = column.readOnly ? 0 : validateValue(raw.values?.[field], column);
      }
      for (const column of columns) {
        if ((MARK_FIELDS as readonly string[]).includes(column.field)) continue;
        if (isQuizField(column.field)) continue;
        if (column.readOnly) continue;
        extraValues[column.field] = validateValue(raw.values?.[column.field], column);
      }
      if (typeof raw.finalExamAbsent === 'boolean') extraValues.__finalExamAbsent = raw.finalExamAbsent;
      return { studentId: raw.studentId, values, extraValues, totalMarks: 0 };
    });
    const [quizRecords, quizTotal] = await Promise.all([
      prisma.managedQuizMark.findMany({ where: { studentId: { in: submittedStudentIds }, classId, subjectId, academicYear, term: semester } }),
      getSharedQuizTotal(subjectId, classId, academicYear, semester),
    ]);
    const quizLimits = { firstMax: quizTotal ?? 0, secondMax: quizTotal ?? 0 };
    const quizByStudent = new Map(quizRecords.map((record) => [record.studentId, record]));
    for (const write of writes) {
      write.totalMarks = columns.reduce((total, column) => total + (column.quizAverage
        ? calculateQuizAverage(quizByStudent.get(write.studentId)?.firstQuiz ?? 0, quizByStudent.get(write.studentId)?.secondQuiz ?? 0, quizLimits, column.max, { first: quizByStudent.get(write.studentId)?.firstQuizAbsent, second: quizByStudent.get(write.studentId)?.secondQuizAbsent })
        : ((MARK_FIELDS as readonly string[]).includes(column.field) ? write.values[column.field as MarkField] : Number(write.extraValues[column.field] ?? 0))), 0);
    }
    await prisma.$transaction(writes.map(({ studentId, values, extraValues, totalMarks }) => prisma.managedStudentMark.upsert({
      where: { studentId_classId_subjectId_academicYear_term: { studentId, classId, subjectId, academicYear, term: semester } },
      create: { studentId, classId, subjectId, updatedById: session.user.id, academicYear, term: semester, ...values, extraMarks: JSON.stringify(extraValues), totalMarks },
      update: { updatedById: session.user.id, ...values, extraMarks: JSON.stringify(extraValues), totalMarks },
    })));
    return NextResponse.json({ ok: true, saved: writes.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save student marks.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

function validateValue(value: unknown, column: MarkColumn) {
  if (value === null || value === undefined || value === '') return 0;
  const score = value;
  if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > column.max) throw new Error(`Invalid ${column.label} mark. Enter a mark from 1 to ${column.max}, or leave it blank.`);
  return score;
}
