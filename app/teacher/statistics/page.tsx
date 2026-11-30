import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { isTeacherSectionEnabled } from '@/lib/teacher-sections';
import StatisticsDashboard from '@/app/statistics/StatisticsDashboard';

export default async function TeacherStatisticsPage(){const session=await getServerSession(authOptions);if(!session?.user)redirect('/login');if(session.user.role!=='TEACHER')redirect('/admin');if(!(await isTeacherSectionEnabled('statistics')))redirect('/teacher');return <StatisticsDashboard role="teacher"/>}
