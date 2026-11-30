import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hasAdminFeature } from '@/lib/custom-admin';
import { isTeacherSectionEnabled } from '@/lib/teacher-sections';
import { getEffectiveMarkScheme, resolveClassGradeId } from '@/lib/managed-mark-schemes';
import { withQuizAverageColumn } from '@/lib/managed-quiz-marks';
import { MARK_FIELDS } from '@/lib/student-marks';

const key = (classId: string, subjectId: string, studentId: string) => `${classId}:${subjectId}:${studentId}`;

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !['ADMIN', 'CUSTOM_ADMIN', 'TEACHER'].includes(session.user.role)) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  const admin = session.user.role === 'ADMIN' || session.user.role === 'CUSTOM_ADMIN';
  if (session.user.role === 'CUSTOM_ADMIN' && !(await hasAdminFeature(session.user, 'studentMarks'))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  if (session.user.role === 'TEACHER' && !(await isTeacherSectionEnabled('statistics'))) return NextResponse.json({ error: 'Statistics are disabled.' }, { status: 403 });
  const q = request.nextUrl.searchParams;
  const teacherId = admin ? q.get('teacherId') ?? '' : session.user.id;
  const requestedClass = q.get('classId') ?? '', requestedSubject = q.get('subjectId') ?? '', year = q.get('academicYear') ?? '2026-2027', term = q.get('semester') ?? '1st Semester';
  const teacher = teacherId ? await prisma.user.findFirst({ where: { id: teacherId, role: 'TEACHER' }, include: { classes: { select: { id: true } }, classTeacherAssignments: { select: { classId: true } }, subjects: { select: { id: true } }, subjectTeacherAssignments: { select: { subjectId: true } } } }) : null;
  if (teacherId && !teacher) return NextResponse.json({ error: 'Teacher not found.' }, { status: 404 });
  if (!admin && teacherId !== session.user.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  const classIds = teacher ? [...new Set([...teacher.classes.map((x) => x.id), ...teacher.classTeacherAssignments.map((x) => x.classId)])] : undefined;
  const subjectIds = teacher ? [...new Set([...teacher.subjects.map((x) => x.id), ...teacher.subjectTeacherAssignments.map((x) => x.subjectId)])] : undefined;
  if (requestedClass && classIds && !classIds.includes(requestedClass) || requestedSubject && subjectIds && !subjectIds.includes(requestedSubject)) return NextResponse.json({ error: 'The selected filter is outside this teacher’s assignments.' }, { status: 403 });
  const classes = await prisma.class.findMany({ where: { ...(classIds ? { id: { in: classIds } } : {}), ...(requestedClass ? { id: requestedClass } : {}) }, include: { students: { select: { id: true, name: true } }, classSubjects: { include: { subject: { select: { id: true, name: true } } } } }, orderBy: { name: 'asc' } });
  const classIdsInScope = classes.map((x) => x.id);
  const allTeacherAssignments = admin && !teacher ? await prisma.user.findMany({ where: { role: 'TEACHER', isActive: true }, select: { classes: { select: { id: true } }, classTeacherAssignments: { select: { classId: true } }, subjects: { select: { id: true } }, subjectTeacherAssignments: { select: { subjectId: true } } } }) : [];
  const assignmentSubjectsByClass = new Map<string, Set<string>>();
  for (const assignedTeacher of allTeacherAssignments) {
    const assignedClasses = new Set([...assignedTeacher.classes.map((x) => x.id), ...assignedTeacher.classTeacherAssignments.map((x) => x.classId)]);
    const assignedSubjects = new Set([...assignedTeacher.subjects.map((x) => x.id), ...assignedTeacher.subjectTeacherAssignments.map((x) => x.subjectId)]);
    for (const assignedClassId of assignedClasses) { const set=assignmentSubjectsByClass.get(assignedClassId)??new Set<string>(); assignedSubjects.forEach((id)=>set.add(id)); assignmentSubjectsByClass.set(assignedClassId,set); }
  }
  const allSubjects = admin && !teacher ? await prisma.subject.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [];
  const subjectIdsInScope = [...new Set(classes.flatMap((c) => { const assigned=teacher?subjectIds??[]:[...(assignmentSubjectsByClass.get(c.id)??[])]; const eligible=c.classSubjects.length?c.classSubjects.map((x)=>x.subjectId).filter((id)=>assigned.includes(id)):assigned; return eligible; }).filter((id) => (!subjectIds || subjectIds.includes(id)) && (!requestedSubject || id === requestedSubject)))];
  const subjects = admin && !teacher && !requestedSubject ? allSubjects : subjectIdsInScope.length ? await prisma.subject.findMany({ where: { id: { in: subjectIdsInScope } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [];
  const [teachersCount, studentsCount, allClassesCount, subjectsCount, lessons, marks, quizzes, history] = await Promise.all([
    admin && !teacher ? prisma.user.count({ where: { role: 'TEACHER', isActive: true } }) : Promise.resolve(teacher ? 1 : 0),
    admin && !teacher ? prisma.student.count() : prisma.student.count({ where: { classId: { in: classIdsInScope } } }),
    admin && !teacher ? prisma.class.count() : Promise.resolve(classes.length),
    admin && !teacher ? prisma.subject.count() : Promise.resolve(subjects.length),
    prisma.lesson.count({ where: { ...(classIds ? { classId: { in: classIdsInScope } } : {}), ...(requestedClass ? { classId: requestedClass } : {}), ...(requestedSubject ? { subjectId: requestedSubject } : {}), ...(teacher ? { teacherId: teacher.id } : {}) } }),
    prisma.managedStudentMark.findMany({ where: { academicYear: year, term, ...(classIdsInScope.length ? { classId: { in: classIdsInScope } } : {}), ...(requestedClass ? { classId: requestedClass } : {}), ...(requestedSubject ? { subjectId: requestedSubject } : {}) }, select: { studentId: true, classId: true, subjectId: true, totalMarks: true, updatedById: true, updatedAt: true, updatedBy: { select: { name: true } }, participation: true, behavior: true, workingQuiz: true, project: true, finalExam: true, extraMarks: true } }),
    prisma.managedQuizMark.findMany({ where: { academicYear: year, term, ...(classIdsInScope.length ? { classId: { in: classIdsInScope } } : {}), ...(requestedClass ? { classId: requestedClass } : {}), ...(requestedSubject ? { subjectId: requestedSubject } : {}) }, select: { studentId: true, classId: true, subjectId: true, firstQuiz: true, secondQuiz: true, firstQuizAbsent: true, secondQuizAbsent: true, updatedById: true, updatedAt: true, updatedBy: { select: { name: true } } } }),
    prisma.managedStudentMark.findMany({ where: { ...(teacher ? { classId: { in: classIdsInScope } } : {}), ...(requestedClass ? { classId: requestedClass } : {}), ...(requestedSubject ? { subjectId: requestedSubject } : {}) }, select: { studentId: true, classId: true, subjectId: true, academicYear: true, term: true, totalMarks: true, student: { select: { name: true } }, class: { select: { name: true } }, subject: { select: { name: true } } }, orderBy: [{ academicYear: 'asc' }, { term: 'asc' }] }),
  ]);
  const rows: { classId: string; className: string; subjectId: string; subjectName: string; studentId: string; studentName: string; q1: 'attended'|'absent'|'notRecorded'; q2: 'attended'|'absent'|'notRecorded'; final: 'attended'|'absent'|'notRecorded'; q1Score: number | null; q2Score: number | null; total: number|null }[] = [];
  const markMap = new Map(marks.map((m) => [key(m.classId,m.subjectId,m.studentId),m]));
  const quizMap = new Map(quizzes.map((m) => [key(m.classId,m.subjectId,m.studentId),m]));
  const classBreakdown: Record<string, {classId:string;className:string;subjectId:string;subjectName:string;students:number;complete:number;partial:number;none:number;q1:{attended:number;absent:number;notRecorded:number};q2:{attended:number;absent:number;notRecorded:number};final:{attended:number;absent:number;notRecorded:number};scoreSum:number;scoreCount:number}> = {};
  const attendance = () => ({ attended: 0, absent: 0, notRecorded: 0 });
  for (const schoolClass of classes) {
    const assigned=teacher?subjectIds??[]:[...(assignmentSubjectsByClass.get(schoolClass.id)??[])];
    // Statistics is an assignment report: the teacher/class assignments and
    // the teacher's subject assignments define the valid pairs. Requiring a
    // separate classSubjects link here hid valid marks for classes whose
    // curriculum-link rows were not populated.
    const links=[...new Set(assigned)].map((subjectId)=>({subjectId}));
    for (const link of links) {
    const subject = subjects.find((s) => s.id === link.subjectId); if (!subject || requestedSubject && subject.id !== requestedSubject) continue;
    const k = `${schoolClass.id}:${subject.id}`;
    const group = classBreakdown[k] ??= { classId:schoolClass.id,className:schoolClass.name,subjectId:subject.id,subjectName:subject.name,students:0,complete:0,partial:0,none:0,q1:attendance(),q2:attendance(),final:attendance(),scoreSum:0,scoreCount:0 };
    const gradeId=await resolveClassGradeId(schoolClass.name,schoolClass.gradeId);
    const effective=await getEffectiveMarkScheme(subject.id,subject.name,gradeId,schoolClass.id);
    const columns=withQuizAverageColumn(effective.columns,subject.name);
    for (const student of schoolClass.students) {
      const record = markMap.get(key(schoolClass.id,subject.id,student.id)); const quiz = quizMap.get(key(schoolClass.id,subject.id,student.id));
      let extra:Record<string,unknown>={}; try { extra=record?JSON.parse(record.extraMarks):{}; } catch { /* ignore malformed legacy field */ }
      const status = (score:number|undefined, absent:boolean|undefined) => absent ? 'absent' : score && score > 0 ? 'attended' : 'notRecorded';
      let extraMarks:Record<string,unknown>={};try{extraMarks=record?JSON.parse(record.extraMarks):{}}catch{ /* ignore malformed legacy values */ }
      const entered=columns.map((column)=>column.quizAverage?Boolean(quiz&&(quiz.firstQuiz>0||quiz.secondQuiz>0||quiz.firstQuizAbsent||quiz.secondQuizAbsent)):column.field==='finalExam'&&extra.__finalExamAbsent===true?true:(MARK_FIELDS as readonly string[]).includes(column.field)?Number(record?.[column.field as keyof typeof record]??0)>0:Number(extraMarks[column.field]??0)>0);
      const enteredCount=entered.filter(Boolean).length;if(enteredCount===columns.length&&columns.length>0)group.complete++;else if(enteredCount>0)group.partial++;else group.none++;
      const hasRecordedScore=columns.some((column)=>column.quizAverage?Boolean(quiz&&(quiz.firstQuiz>0||quiz.secondQuiz>0)):column.field==='finalExam'&&extra.__finalExamAbsent===true?false:(MARK_FIELDS as readonly string[]).includes(column.field)?Number(record?.[column.field as keyof typeof record]??0)>0:Number(extraMarks[column.field]??0)>0);
      const latestEdit=record&&quiz?(record.updatedAt>quiz.updatedAt?record:quiz):record??quiz;
      const row={ classId:schoolClass.id,className:schoolClass.name,subjectId:subject.id,subjectName:subject.name,studentId:student.id,studentName:student.name,q1:status(quiz?.firstQuiz,quiz?.firstQuizAbsent),q2:status(quiz?.secondQuiz,quiz?.secondQuizAbsent),final:status(record?.finalExam,extra.__finalExamAbsent===true),q1Score:quiz&&quiz.firstQuiz>0?quiz.firstQuiz:null,q2Score:quiz&&quiz.secondQuiz>0?quiz.secondQuiz:null,total:record&&hasRecordedScore?record.totalMarks:null,teacherName:latestEdit?.updatedBy?.name??null,updatedAt:latestEdit?.updatedAt?.toISOString()??null } as const;
      rows.push(row); group.students++;
      for (const assessment of ['q1','q2','final'] as const) group[assessment][row[assessment]]++;
      if(record&&hasRecordedScore){group.scoreSum+=record.totalMarks;group.scoreCount++;}
    }
    }
  }
  const sums = { q1:attendance(),q2:attendance(),final:attendance() };
  for(const row of rows) for(const assessment of ['q1','q2','final'] as const) sums[assessment][row[assessment]]++;
  const absentStudents=rows.filter((row)=>row.q1==='absent'||row.q2==='absent'||row.final==='absent');
  const filteredTeachers=admin ? await prisma.user.findMany({where:{role:'TEACHER',isActive:true},select:{id:true,name:true}}) : [];
  const counts={students:studentsCount,teachers:teachersCount,classes:allClassesCount,subjects:subjectsCount,lessons};
  return NextResponse.json({ counts, teachers:filteredTeachers, classes:classes.map(({id,name})=>({id,name})), subjects, attendance:sums, absentStudents, rows, history:history.map((item)=>({studentId:item.studentId,studentName:item.student.name,className:item.class.name,subjectName:item.subject.name,academicYear:item.academicYear,semester:item.term,total:item.totalMarks})), breakdown:Object.values(classBreakdown).map(({scoreSum,scoreCount,...row})=>({...row,average:scoreCount?scoreSum/scoreCount:null,averageStudents:scoreCount})), teacherId:teacher?.id??'', academicYear:year, semester:term });
}
