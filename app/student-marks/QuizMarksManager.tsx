'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import { toast } from 'react-hot-toast';
import { SEMESTERS } from '@/lib/academic-periods';
import { ControlLoader } from '@/app/components/ControlLoader';
import { useAdminFeature } from '@/app/admin/useAdminFeature';
import { MarkDeadlineCountdown } from '@/app/student-marks/MarkDeadlineCountdown';
import { quizCalculation } from '@/lib/quiz-math.mjs';
import { announceSchoolDataUpdated } from '@/lib/client-data-events';

type Item = { id: string; name: string };
type Teacher = Item & { classes: Item[]; subjects: Item[] };
type Student = Item & { firstQuiz: number; secondQuiz: number; firstQuizAbsent: boolean; secondQuizAbsent: boolean };
type Props = { mode: 'admin' | 'teacher' };
const years = ['2024-2025', '2025-2026', '2026-2027'];
const semesters = SEMESTERS;
const control = 'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm focus:border-[#e16262] focus:outline-none focus:ring-2 focus:ring-[#fce1e1]';

export default function QuizMarksManager({ mode }: Props) {
  const admin = mode === 'admin';
  useAdminFeature('quizMarks', admin);
  const rtl = useLocale() === 'ar';
  const { data, status } = useSession();
  const router = useRouter();
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [subjects, setSubjects] = useState<Item[]>([]);
  const [teacherId, setTeacherId] = useState('');
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [semester, setSemester] = useState<string>(semesters[0]);
  const [students, setStudents] = useState<Student[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [limits, setLimits] = useState({ firstMax: 10, secondMax: 10 });
  const [quizTotal, setQuizTotal] = useState(10);
  const [quizWeight, setQuizWeight] = useState<number | null>(null);
  const [quizTotalError, setQuizTotalError] = useState('');
  const [configSubjectId, setConfigSubjectId] = useState('');
  const [subjectDropdownOpen, setSubjectDropdownOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [loadedQueryKey, setLoadedQueryKey] = useState('');
  const [teacherCanEdit, setTeacherCanEdit] = useState(true);
  const [submissionDeadline, setSubmissionDeadline] = useState<string | null>(null);
  const selectedTeacher = teachers.find((teacher) => teacher.id === teacherId);
  const classes = selectedTeacher?.classes ?? [];
  const teacherSubjects = selectedTeacher?.subjects ?? [];
  const configSubject = subjects.find((subject) => subject.id === configSubjectId);

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login');
    if (status !== 'authenticated') return;
    if ((admin && !['ADMIN', 'CUSTOM_ADMIN'].includes(data?.user?.role ?? '')) || (!admin && data?.user?.role !== 'TEACHER')) { router.replace('/'); return; }
    let live = true;
    void (async () => {
      try {
        if (!admin) {
          const sectionResponse = await fetch('/api/admin/teacher-sections', { cache: 'no-store' });
          const sectionData = await sectionResponse.json();
          if (sectionResponse.ok && sectionData.sections?.quizMarks === false) { router.replace('/teacher'); return; }
          const response = await fetch('/api/student-marks/options', { cache: 'no-store' });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error);
          if (live && result.teacher) { setTeachers([result.teacher]); setTeacherId(result.teacher.id); }
        } else {
          // Use the existing admin academic catalog as the source of subjects. This
          // keeps subject management independent from quiz scheme records.
          const response = await fetch('/api/admin/academic-management', { cache: 'no-store' });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error);
          if (live) {
            const adminTeachers = (result.teachers ?? []).map((teacher: { id: string; name: string; classes?: Item[]; classTeacherAssignments?: { class: Item }[]; subjects?: Item[]; subjectTeacherAssignments?: { subject: Item }[] }) => ({
              id: teacher.id, name: teacher.name,
              classes: [...new Map([...(teacher.classes ?? []), ...(teacher.classTeacherAssignments ?? []).map(({ class: item }) => item)].map((item) => [item.id, item])).values()],
              subjects: [...new Map([...(teacher.subjects ?? []), ...(teacher.subjectTeacherAssignments ?? []).map(({ subject }) => subject)].map((item) => [item.id, item])).values()],
            }));
            setTeachers(adminTeachers); setSubjects(result.subjects ?? []);
            if (result.subjects?.[0]) setConfigSubjectId(result.subjects[0].id);
          }
        }
      } catch (error) { if (live) toast.error(error instanceof Error ? error.message : 'Could not load quiz marks.'); }
      finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [status, data?.user?.role, admin, router]);

  useEffect(() => {
    if (admin || status !== 'authenticated') return;
    let live = true;
    void fetch('/api/admin/mark-submission-policy', { cache: 'no-store' }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (live) { setTeacherCanEdit(result.canEdit !== false); setSubmissionDeadline(result.policy?.deadlineAt ?? null); }
    }).catch((error) => { if (live) toast.error(error instanceof Error ? error.message : 'Could not check the mark deadline.'); });
    return () => { live = false; };
  }, [admin, status]);

  useEffect(() => {
    if (!admin || !configSubjectId) return;
    let live = true;
    void fetch(`/api/quiz-marks/scheme?subjectId=${encodeURIComponent(configSubjectId)}`, { cache: 'no-store' }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (live) setLimits(result.scheme ? { firstMax: result.scheme.sharedTotal ?? Math.max(result.scheme.firstMax, result.scheme.secondMax), secondMax: result.scheme.sharedTotal ?? Math.max(result.scheme.firstMax, result.scheme.secondMax) } : { firstMax: 10, secondMax: 10 });
    }).catch((error) => { if (live) toast.error(error instanceof Error ? error.message : 'Could not load this subject’s quiz limits.'); });
    return () => { live = false; };
  }, [admin, configSubjectId]);

  useEffect(() => {
    setStudents([]);
    setLoadedQueryKey('');
    if (!teacherId || !classId || !subjectId) { setLoadingStudents(false); return; }
    const controller = new AbortController();
    const queryKey = JSON.stringify([teacherId, classId, subjectId, academicYear, semester]);
    setLoadingStudents(true);
    const query = new URLSearchParams({ teacherId, classId, subjectId, academicYear, semester });
    void fetch(`/api/quiz-marks?${query}`, { cache: 'no-store', signal: controller.signal }).then(async (response) => {
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(result.error);
      setStudents(result.students ?? []);
      const sharedTotal = result.quizTotal ?? Math.max(result.scheme?.firstMax ?? 10, result.scheme?.secondMax ?? 10);
      setQuizTotal(sharedTotal);
      setQuizWeight(typeof result.quizWeight === 'number' ? result.quizWeight : null);
      if (!admin) setLimits({ firstMax: sharedTotal, secondMax: sharedTotal });
      setLoadedQueryKey(queryKey);
    }).catch((error) => { if (error.name !== 'AbortError') toast.error(error instanceof Error ? error.message : 'Could not load quiz marks.'); })
      .finally(() => { if (!controller.signal.aborted) setLoadingStudents(false); });
    return () => controller.abort();
  }, [teacherId, classId, subjectId, academicYear, semester, admin]);

  function update(studentId: string, field: 'firstQuiz' | 'secondQuiz', raw: string) {
    const value = raw === '' ? 0 : Number(raw);
    setStudents((current) => current.map((student) => student.id === studentId ? { ...student, [field]: raw === '' || !Number.isFinite(value) || value <= 0 ? 0 : value } : student));
  }
  function toggleQuizAbsent(studentId: string, field: 'firstQuizAbsent' | 'secondQuizAbsent') {
    setStudents((current) => current.map((student) => student.id === studentId ? { ...student, [field]: !student[field] } : student));
  }
  async function saveMarks() {
    const activeQueryKey = JSON.stringify([teacherId, classId, subjectId, academicYear, semester]);
    if (!classId || !subjectId || !teacherId || loadedQueryKey !== activeQueryKey || loadingStudents) return;
    if (!Number.isInteger(quizTotal) || quizTotal < 1) { setQuizTotalError(rtl ? 'أدخل إجمالي درجات الاختبار أولًا.' : 'Enter the quiz total first.'); return; }
    const invalidMark = students.some((student) => (!student.firstQuizAbsent && student.firstQuiz > quizTotal) || (!student.secondQuizAbsent && student.secondQuiz > quizTotal));
    if (invalidMark) { toast.error(rtl ? 'درجة الاختبار لا يمكن أن تتجاوز الإجمالي.' : 'Quiz mark cannot be more than the quiz total.'); return; }
    setQuizTotalError('');
    setSaving(true);
    try {
      const response = await fetch('/api/quiz-marks', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teacherId, classId, subjectId, academicYear, semester, quizTotal, students: students.map(({ id, firstQuiz, secondQuiz, firstQuizAbsent, secondQuizAbsent }) => ({ studentId: id, firstQuiz: firstQuiz || null, secondQuiz: secondQuiz || null, firstQuizAbsent, secondQuizAbsent })) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      announceSchoolDataUpdated();
      toast.success(rtl ? `تم حفظ درجات ${result.saved} طالباً.` : `Quiz marks saved for ${result.saved} students.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not save quiz marks.'); }
    finally { setSaving(false); }
  }
  async function saveLimits() {
    if (!configSubjectId) return;
    setSaving(true);
    try {
      const response = await fetch('/api/quiz-marks/scheme', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subjectId: configSubjectId, sharedTotal: Math.max(limits.firstMax, limits.secondMax) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      toast.success(rtl ? 'تم حفظ حدود الاختبارات.' : 'Quiz maximum marks saved.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Could not save quiz limits.'); }
    finally { setSaving(false); }
  }

  return <main dir={rtl ? 'rtl' : 'ltr'} className="mx-auto w-full max-w-[1300px] px-4 py-8 sm:px-7 xl:px-10">
    {(loading || loadingStudents || saving) && <ControlLoader message={rtl ? 'يرجى الانتظار، جارٍ معالجة طلبك…' : 'Please wait, we are processing your request…'} />}
    <p className="text-xs font-black uppercase tracking-[0.16em] text-red-800">{admin ? (rtl ? 'إدارة درجات الاختبارات' : 'Quiz marks administration') : (rtl ? 'مساحة المعلم' : 'Teacher workspace')}</p>
    <h1 className="mt-2 text-3xl font-black text-slate-900">{rtl ? 'درجات الاختبارات القصيرة' : 'Quiz Marks'}</h1>
    <p className="mt-2 text-slate-500">{rtl ? 'أدخل درجتي الاختبارين؛ سيحسب النظام متوسطهما ويحوّله تلقائياً إلى الدرجة القصوى لرأس الاختبار في كشف الفصل.' : 'Enter both quiz scores. Their normalized average is automatically scaled to the Quiz header maximum in the class report.'}</p>
    {!admin && !teacherCanEdit && <p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">{rtl ? `انتهى موعد إدخال الدرجات${submissionDeadline ? ` في ${new Date(submissionDeadline).toLocaleString()}` : ''}. يمكنك عرض الدرجات فقط.` : `The mark submission deadline has passed${submissionDeadline ? ` (${new Date(submissionDeadline).toLocaleString()})` : ''}. You can view marks but cannot edit them.`}</p>}
    {!admin && teacherCanEdit && submissionDeadline && <div className="mt-4"><MarkDeadlineCountdown deadline={submissionDeadline} rtl={rtl} /></div>}
    {admin && <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-black text-slate-900">{rtl ? 'الدرجة القصوى حسب المادة' : 'Set quiz maximums by subject'}</h2>
      <p className="mt-1 text-sm text-slate-500">{rtl ? 'إجمالي واحد مشترك للاختبارين، ويُستخدم افتراضيًا في جدول كل فصل ومادة.' : 'One shared total for both quizzes; it is the default for each class and subject table.'}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3 sm:items-end">
        <div className="relative text-sm font-semibold text-slate-700"><span>{rtl ? 'المادة' : 'Subject'}</span><button type="button" aria-haspopup="listbox" aria-expanded={subjectDropdownOpen} disabled={loading || subjects.length === 0} onClick={() => setSubjectDropdownOpen((open) => !open)} className={`${control} mt-2 flex items-center justify-between text-start disabled:cursor-not-allowed disabled:bg-slate-100`}><span>{loading ? (rtl ? 'جارٍ تحميل المواد…' : 'Loading subjects…') : configSubject?.name ?? (rtl ? 'اختر المادة' : subjects.length ? 'Choose a subject' : 'No subjects available')}</span><span aria-hidden className="ms-3 text-slate-400">{subjectDropdownOpen ? '▴' : '▾'}</span></button>{subjectDropdownOpen && <div role="listbox" aria-label={rtl ? 'المواد' : 'Subjects'} className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">{subjects.map((item) => <button type="button" role="option" aria-selected={item.id === configSubjectId} key={item.id} onClick={() => { setConfigSubjectId(item.id); setSubjectDropdownOpen(false); }} className={`block w-full rounded-lg px-3 py-2 text-start text-sm font-medium ${item.id === configSubjectId ? 'bg-red-50 text-red-950' : 'text-slate-700 hover:bg-slate-50'}`}>{item.name}</button>)}</div>}{!loading && subjects.length === 0 && <span className="mt-1 block text-xs font-medium text-amber-800">{rtl ? 'لم يتم تحميل أي مواد.' : 'No subjects were returned for this account.'}</span>}</div>
        <label className="text-sm font-semibold text-slate-700">{rtl ? 'إجمالي الاختبارين من' : 'Shared quiz total (out of)'}<input type="number" min="1" max="10000" step="1" className={`${control} mt-2`} value={Math.max(limits.firstMax, limits.secondMax)} onChange={(event) => { const total = Number(event.target.value); setLimits({ firstMax: total, secondMax: total }); }} /></label>
        <button type="button" disabled={saving || !configSubject} onClick={() => void saveLimits()} className="rounded-xl bg-[#222831] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{rtl ? 'حفظ الحدود' : 'Save maximums'}</button>
      </div>
    </section>}
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {admin && <label className="text-sm font-semibold text-slate-700">{rtl ? 'المعلم' : 'Teacher'}<select className={`${control} mt-2`} value={teacherId} onChange={(event) => { setTeacherId(event.target.value); setClassId(''); setSubjectId(''); }}><option value="">{rtl ? 'اختر المعلم' : 'Choose teacher'}</option>{teachers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <label className="text-sm font-semibold text-slate-700">{rtl ? 'الفصل' : 'Class'}<select className={`${control} mt-2`} value={classId} onChange={(event) => setClassId(event.target.value)}><option value="">{rtl ? 'اختر الفصل' : 'Choose class'}</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="text-sm font-semibold text-slate-700">{rtl ? 'المادة' : 'Subject'}<select className={`${control} mt-2`} value={subjectId} onChange={(event) => setSubjectId(event.target.value)}><option value="">{rtl ? 'اختر المادة' : 'Choose subject'}</option>{teacherSubjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="text-sm font-semibold text-slate-700">{rtl ? 'السنة الدراسية' : 'Academic year'}<select className={`${control} mt-2`} value={academicYear} onChange={(event) => setAcademicYear(event.target.value)}>{years.map((year) => <option key={year}>{year}</option>)}</select></label>
        <label className="text-sm font-semibold text-slate-700">{rtl ? 'الفصل الدراسي' : 'Semester'}<select className={`${control} mt-2`} value={semester} onChange={(event) => setSemester(event.target.value)}>{semesters.map((term) => <option key={term} value={term}>{rtl ? ({ '1st Semester': 'الفصل الدراسي الأول', '2nd Semester': 'الفصل الدراسي الثاني' } as Record<string, string>)[term] : term}</option>)}</select></label>
      </div>
    </section>
    <section className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="text-lg font-bold text-slate-900">{classes.find((item) => item.id === classId)?.name ?? (rtl ? 'قائمة الطلاب' : 'Class roster')}</h2><p className="mt-1 text-sm text-slate-500">{teacherSubjects.find((item) => item.id === subjectId)?.name ?? (rtl ? 'اختر الفصل والمادة' : 'Choose a class and subject')}</p></div>{students.length > 0 && <button type="button" onClick={() => void saveMarks()} disabled={saving || loadingStudents || !admin && !teacherCanEdit || !classId || loadedQueryKey !== JSON.stringify([teacherId, classId, subjectId, academicYear, semester])} className="rounded-xl bg-[#222831] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? (rtl ? 'جارٍ الحفظ…' : 'Saving…') : (rtl ? 'حفظ درجات الاختبارات' : 'Save quiz marks')}</button>}</div>
      {classId && subjectId && <div className="grid gap-3 border-b border-slate-100 bg-slate-50 px-5 py-4 sm:grid-cols-[minmax(200px,280px)_1fr] sm:items-end"><label className="text-sm font-bold text-slate-800">{rtl ? 'إجمالي الاختبارين من' : 'Quiz total (out of)'}<input type="number" min="1" max="10000" step="1" value={quizTotal} onChange={(event) => { setQuizTotal(Number(event.target.value)); setQuizTotalError(''); }} className={`${control} mt-1.5`} aria-invalid={Boolean(quizTotalError)} /><span className="mt-1 block text-xs font-medium text-rose-700">{quizTotalError || (quizWeight === null ? (rtl ? 'وزن الاختبار غير مضبوط في إعداد الدرجات.' : 'Quiz weight is not set in Mark Setup.') : '')}</span></label><p className="text-xs leading-5 text-slate-600">{rtl ? `المتوسط يُقرب نصفياً إلى العلامة الصحيحة، ثم يُحوّل إلى وزن الاختبار (${quizWeight ?? '—'}) ويُقرب نصفياً.` : `Average is rounded half-up to a whole mark, scaled to the Quiz weight (${quizWeight ?? '—'}), then rounded half-up.`}</p></div>}
      {students.length > 0 && <label className="block border-b border-slate-100 px-5 py-3 text-xs font-semibold text-slate-600">{rtl ? 'بحث باسم الطالب' : 'Search students'}<input value={studentSearch} onChange={(event)=>setStudentSearch(event.target.value)} className={`${control} mt-1.5 max-w-sm`} placeholder={rtl?'اكتب اسم الطالب':'Type a student name'} /></label>}
      {loading || loadingStudents ? <p className="px-5 py-12 text-center text-sm text-slate-500">{rtl ? 'جارٍ التحميل…' : 'Loading…'}</p> : students.length === 0 ? <p className="px-5 py-12 text-center text-sm text-slate-500">{rtl ? 'اختر الفصل والمادة لعرض الطلاب.' : 'Choose a class and subject to load students.'}</p> : <div className="overflow-x-auto"><table className="w-full min-w-[850px] border-collapse text-sm"><thead className="bg-[#222831] text-white"><tr><th className="px-3 py-3 text-center">{rtl ? 'م' : '#'}</th><th className="px-4 py-3 text-start">{rtl ? 'اسم الطالب' : 'Student'}</th><th className="px-3 py-3 text-center">{rtl ? `الاختبار الأول من ${quizTotal}` : `Quiz 1 (out of ${quizTotal})`}</th><th className="px-3 py-3 text-center">{rtl ? `الاختبار الثاني من ${quizTotal}` : `Quiz 2 (out of ${quizTotal})`}</th><th className="px-3 py-3 text-center">{rtl ? 'متوسط الاختبار' : 'Quiz average'}</th></tr></thead><tbody className="divide-y divide-slate-100">{students.filter(student=>student.name.toLocaleLowerCase().includes(studentSearch.trim().toLocaleLowerCase())).map((student, index) => { const math = quizCalculation(student.firstQuiz, student.secondQuiz, quizTotal, quizWeight ?? 0, { first: student.firstQuizAbsent, second: student.secondQuizAbsent }); return <tr key={student.id} className="even:bg-slate-50"><td className="px-3 py-3 text-center text-slate-500">{index + 1}</td><td className="px-4 py-3 font-semibold text-slate-900">{student.name}</td>{(['firstQuiz', 'secondQuiz'] as const).map((field) => { const absentField = field === 'firstQuiz' ? 'firstQuizAbsent' : 'secondQuizAbsent'; const absent = student[absentField]; return <td key={field} className="p-2"><div className="flex flex-col gap-2"><input aria-label={`${student.name} ${field}`} type="number" min="1" max={quizTotal} value={absent ? undefined : student[field] || undefined} placeholder={absent ? (rtl ? 'غائب' : 'Absent') : ''} disabled={absent || (!admin && !teacherCanEdit)} onChange={(event) => update(student.id, field, event.target.value)} className={`w-full rounded-lg border px-2 py-2 text-center font-semibold disabled:bg-amber-50 disabled:text-amber-800 ${absent ? 'border-amber-300' : 'border-slate-200'}`} /><label className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-amber-800"><input type="checkbox" checked={absent} disabled={!admin && !teacherCanEdit} onChange={() => toggleQuizAbsent(student.id, absentField)} />{rtl ? 'غائب' : 'Absent'}</label></div></td>; })}<td className="px-3 py-3 text-center text-xs font-bold text-slate-700">{math.incomplete ? (rtl ? 'غير مكتمل' : 'Incomplete') : math.average === null ? '—' : <><span>{math.average.toFixed(1)}/{quizTotal} → {math.roundedAverage}/{quizTotal}</span><span className="mt-1 block text-slate-500">{math.scaled?.toFixed(1)}/{quizWeight ?? '—'} → {math.applied}/{quizWeight ?? '—'}</span>{student.firstQuizAbsent || student.secondQuizAbsent ? <span className="mt-1 block font-medium text-amber-800">{student.firstQuizAbsent ? 'Quiz 1' : 'Quiz 2'} absent — one quiz only</span> : null}</>}</td></tr>; })}{!students.some(student=>student.name.toLocaleLowerCase().includes(studentSearch.trim().toLocaleLowerCase()))&&<tr><td colSpan={5} className="px-5 py-8 text-center text-slate-500">{rtl?'لا يوجد طلاب بهذا الاسم.':'No matching students.'}</td></tr>}</tbody></table></div>}
    </section>
  </main>;
}
