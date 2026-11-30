'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useLocale } from 'next-intl';
import { subscribeSchoolDataUpdated } from '@/lib/client-data-events';

type SectionKey = 'weeklyPlans' | 'todaysProgress' | 'studentMarks' | 'quizMarks' | 'studentReports';
type SectionKeyFull = SectionKey | 'absentMarking' | 'statistics';
type TeacherSections = Record<SectionKeyFull, boolean>;
const sectionDetails: Record<SectionKeyFull, { href: string; title: { en: string; ar: string }; description: { en: string; ar: string } }> = {
  weeklyPlans: { href: '/teacher/weekly-plans', title: { en: 'Weekly plans', ar: 'الخطط الأسبوعية' }, description: { en: 'Prepare and review your weekly teaching plans.', ar: 'أعدّ خططك الأسبوعية وراجعها.' } },
  todaysProgress: { href: '/teacher/todays-progress', title: { en: 'Today’s progress', ar: 'إنجاز اليوم' }, description: { en: 'Record and follow your class progress for today.', ar: 'سجّل وتابع إنجاز حصص اليوم.' } },
  studentMarks: { href: '/teacher/student-marks', title: { en: 'Student marks', ar: 'درجات الطلاب' }, description: { en: 'Enter and review marks for your classes.', ar: 'أدخل درجات طلاب فصولك وراجعها.' } },
  quizMarks: { href: '/teacher/quiz-marks', title: { en: 'Quiz marks', ar: 'درجات الاختبارات القصيرة' }, description: { en: 'Record and review short quiz results.', ar: 'سجّل نتائج الاختبارات القصيرة وراجعها.' } },
  studentReports: { href: '/reports', title: { en: 'Student reports', ar: 'تقارير الطلاب' }, description: { en: 'Write progress reports and recommendations for students.', ar: 'اكتب تقارير تقدم الطلاب وتوصياتهم.' } },
  absentMarking: { href: '/teacher/absent-marking', title: { en: 'Absent marking', ar: 'تسجيل الغياب' }, description: { en: 'Record attendance status for each assessment.', ar: 'سجّل حالة الحضور لكل تقييم.' } },
  statistics: { href: '/teacher/statistics', title: { en: 'Statistics', ar: 'الإحصائيات' }, description: { en: 'Review your class attendance and marks overview.', ar: 'راجع ملخص الحضور والدرجات لفصولك.' } },
};

export default function TeacherHomePage() {
  const rtl = useLocale() === 'ar';
  const { data: session } = useSession();
  const [sections, setSections] = useState<TeacherSections | null>(null);
  const [error, setError] = useState(false);
  const [counts, setCounts] = useState<{classes:number;students:number;lessonsToday:number;lessonsWeek:number;markPairs:number;marksComplete:number;marksMissing:number}|null>(null);
  useEffect(() => {
    let active = true;
    void fetch('/api/admin/teacher-sections', { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error('Could not load teacher sections');
      const result = await response.json();
      if (active) setSections(result.sections as TeacherSections);
    }).catch((cause) => { console.error('[teacher-home] Could not load enabled teacher sections.', cause); if (active) setError(true); });
    return () => { active = false; };
  }, []);
  useEffect(()=>{let active=true;const refresh=()=>void fetch('/api/teacher/dashboard',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(x=>{if(active&&x)setCounts(x)}).catch(()=>undefined);refresh();const unsubscribe=subscribeSchoolDataUpdated(refresh);const timer=window.setInterval(refresh,15000);return()=>{active=false;unsubscribe();window.clearInterval(timer)}},[]);

  const available = sections ? (Object.keys(sectionDetails) as SectionKeyFull[]).filter((key) => sections[key]) : [];
  return <main dir={rtl ? 'rtl' : 'ltr'} className="mx-auto min-h-[calc(100vh-64px)] w-full max-w-[1200px] bg-white px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
    <section className="relative overflow-hidden rounded-2xl border border-slate-700/70 bg-slate-900 px-5 py-5 text-white shadow-xl shadow-slate-900/10 sm:px-8 sm:py-6">
      <p className="text-[11px] font-bold uppercase tracking-[.18em] text-emerald-200">{rtl ? 'مساحة المعلم' : 'TEACHER WORKSPACE'}</p>
      <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">{rtl ? `مرحبًا، ${session?.user?.name || 'بك'}` : `Welcome${session?.user?.name ? `, ${session.user.name}` : ''}`}</h1>
      <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-300">{rtl ? 'اختر القسم الذي تريد العمل عليه. ستظهر هنا الأقسام المتاحة لك.' : 'Choose where you want to work. Your enabled sections are ready below.'}</p>
      <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white"><span className="h-2 w-2 rounded-full bg-emerald-400" />{sections === null ? (rtl ? 'جارٍ تحميل الأقسام…' : 'Loading your sections…') : rtl ? `${available.length} أقسام متاحة` : `${available.length} available ${available.length === 1 ? 'section' : 'sections'}`}</div>
    </section>
    {counts&&<section className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">{[[rtl?'الفصول':'Classes',counts.classes],[rtl?'الطلاب':'Students taught',counts.students],[rtl?'دروس اليوم':'Lessons today',counts.lessonsToday],[rtl?'دروس هذا الأسبوع':'Lessons this week',counts.lessonsWeek],[rtl?'فصول اكتملت درجاتها':'Classes with marks complete',`${counts.marksComplete} / ${counts.markPairs}`],[rtl?'فصول لم تكتمل درجاتها':'Classes still missing marks',counts.marksMissing]].map(([label,value])=><article key={String(label)} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 text-2xl font-black text-slate-900">{value}</p></article>)}</section>}
    <div className="mb-3 mt-6"><p className="text-[11px] font-bold uppercase tracking-[.16em] text-emerald-800">{rtl ? 'مساحة العمل' : 'YOUR WORKSPACE'}</p><h2 className="mt-1 text-lg font-extrabold text-slate-900 sm:text-xl">{rtl ? 'ابدأ من هنا' : 'Get started'}</h2></div>
    {error ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800">{rtl ? 'تعذر تحميل أقسام المعلم. حدّث الصفحة أو تواصل مع المسؤول.' : 'Could not load your teacher sections. Refresh the page or contact the administrator.'}</div> : sections === null ? <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white" />)}</div> : available.length === 0 ? <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center"><h3 className="font-bold text-slate-800">{rtl ? 'لا توجد أقسام متاحة' : 'No sections are available'}</h3><p className="mt-2 text-sm text-slate-500">{rtl ? 'اطلب من مسؤول النظام تفعيل الأقسام المطلوبة.' : 'Ask the administrator to enable the sections you need.'}</p></div> : <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3">{available.map((key, index) => <Link key={key} href={sectionDetails[key].href} className="group rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md hover:shadow-emerald-950/5 focus:outline-none focus:ring-4 focus:ring-emerald-100 sm:p-4"><div className="flex items-start justify-between gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-emerald-50 to-teal-100 text-xs font-black tracking-wide text-emerald-900 ring-1 ring-emerald-100">{String(index + 1).padStart(2, '0')}</span><span aria-hidden className="text-lg text-slate-300 transition group-hover:text-emerald-700">{rtl ? '←' : '→'}</span></div><h3 className="mt-3 text-sm font-bold text-slate-900 group-hover:text-emerald-800 sm:text-base">{rtl ? sectionDetails[key].title.ar : sectionDetails[key].title.en}</h3><p className="mt-1 min-h-10 text-xs leading-5 text-slate-500">{rtl ? sectionDetails[key].description.ar : sectionDetails[key].description.en}</p><span className="mt-2 inline-flex items-center gap-2 text-xs font-bold text-emerald-800">{rtl ? 'فتح القسم' : 'Open section'}<span aria-hidden>↗</span></span></Link>)}</div>}
  </main>;
}
