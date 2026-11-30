import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import StatisticsDashboard from '@/app/statistics/StatisticsDashboard';
import { hasAdminFeature } from '@/lib/custom-admin';

export default async function AdminStatisticsPage(){const session=await getServerSession(authOptions);if(!session?.user)redirect('/login');if(!['ADMIN','CUSTOM_ADMIN'].includes(session.user.role))redirect('/');if(session.user.role==='CUSTOM_ADMIN'&&!(await hasAdminFeature(session.user,'studentMarks')))redirect('/admin');return <StatisticsDashboard role="admin"/>}
