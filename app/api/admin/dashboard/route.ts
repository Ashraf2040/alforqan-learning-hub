import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hasAnyAdminFeature } from '@/lib/custom-admin';

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user || !(await hasAnyAdminFeature(session.user, ['people', 'teacherProgress', 'studentMarks']))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  const [teachers, students, classes, subjects, recentLessons] = await Promise.all([
    prisma.user.count({ where: { role: 'TEACHER', isActive: true } }),
    prisma.student.count(),
    prisma.class.count(),
    prisma.subject.count(),
    prisma.lesson.findMany({ take: 5, orderBy: { createdAt: 'desc' }, select: {
      id: true, createdAt: true, teacher: { select: { name: true } },
      class: { select: { name: true } }, subject: { select: { name: true } },
    } }),
  ]);

  return NextResponse.json({ teachers, students, classes, subjects, recentLessons });
}
