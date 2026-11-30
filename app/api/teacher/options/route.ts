import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isTeacherSectionEnabled } from '@/lib/teacher-sections';
import { sortBySchoolName } from '@/lib/school-sort';

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== 'TEACHER') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const section = request.nextUrl.searchParams.get('section') === 'todaysProgress' ? 'todaysProgress' : 'weeklyPlans';
  if (!(await isTeacherSectionEnabled(section))) return NextResponse.json({ error: `${section === 'todaysProgress' ? 'Today’s progress' : 'Weekly plans'} are disabled for your account.`, sectionDisabled: true }, { status: 403 });
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, include: {
    classes: { orderBy: { name: 'asc' } }, classTeacherAssignments: { include: { class: true } },
    subjects: { orderBy: { name: 'asc' } }, subjectTeacherAssignments: { include: { subject: true } },
  } });
  const classes = sortBySchoolName([...new Map([...(user?.classes ?? []), ...(user?.classTeacherAssignments ?? []).map((item) => item.class)].map((item) => [item.id, item])).values()]);
  const subjects = sortBySchoolName([...new Map([...(user?.subjects ?? []), ...(user?.subjectTeacherAssignments ?? []).map((item) => item.subject)].map((item) => [item.id, item])).values()]);
  return NextResponse.json({ classes, subjects });
}
