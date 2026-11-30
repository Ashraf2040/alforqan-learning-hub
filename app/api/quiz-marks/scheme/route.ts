import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hasAdminFeature } from '@/lib/custom-admin';

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !(await hasAdminFeature(session.user, 'quizMarks'))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  const subjectId = request.nextUrl.searchParams.get('subjectId');
  if (subjectId) {
    const scheme = await prisma.managedQuizScheme.findUnique({ where: { subjectId }, select: { firstMax: true, secondMax: true } });
    return NextResponse.json({ scheme: scheme ? { ...scheme, sharedTotal: Math.max(scheme.firstMax, scheme.secondMax) } : null });
  }
  const [subjects, schemes, teachers] = await Promise.all([
    prisma.subject.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.managedQuizScheme.findMany({ select: { subjectId: true, firstMax: true, secondMax: true } }),
    prisma.user.findMany({ where: { role: 'TEACHER' }, orderBy: { name: 'asc' }, include: { classes: { select: { id: true, name: true } }, classTeacherAssignments: { include: { class: { select: { id: true, name: true } } } }, subjects: { select: { id: true, name: true } }, subjectTeacherAssignments: { include: { subject: { select: { id: true, name: true } } } } } }),
  ]);
  return NextResponse.json({ subjects, schemes, teachers: teachers.map((teacher) => ({ id: teacher.id, name: teacher.name, classes: [...new Map([...teacher.classes, ...teacher.classTeacherAssignments.map(({ class: item }) => item)].map((item) => [item.id, item])).values()], subjects: [...new Map([...teacher.subjects, ...teacher.subjectTeacherAssignments.map(({ subject }) => subject)].map((item) => [item.id, item])).values()] })) });
}

export async function PUT(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || !(await hasAdminFeature(session.user, 'quizMarks'))) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  try {
    const body = await request.json();
    const subjectId = String(body.subjectId ?? ''), sharedTotal = body.sharedTotal;
    if (!subjectId || !Number.isInteger(sharedTotal) || sharedTotal < 1 || sharedTotal > 10000) return NextResponse.json({ error: 'Enter a whole-number quiz total greater than 0.' }, { status: 400 });
    const firstMax = Number(sharedTotal), secondMax = Number(sharedTotal);
    const saved = await prisma.managedQuizScheme.upsert({ where: { subjectId }, create: { subjectId, firstMax, secondMax }, update: { firstMax, secondMax } });
    return NextResponse.json({ scheme: saved });
  } catch { return NextResponse.json({ error: 'Could not save quiz limits.' }, { status: 500 }); }
}
