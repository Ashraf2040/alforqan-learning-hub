'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from 'next-intl';
import { toast } from 'react-hot-toast';
import { SEMESTERS } from '@/lib/academic-periods';
import { useAdminFeature } from '@/app/admin/useAdminFeature';
import { announceSchoolDataUpdated } from '@/lib/client-data-events';

type Item = { id: string; name: string };
type Teacher = Item & { classes: Item[]; subjects: Item[] };
type Student = Item & { quiz1Absent: boolean; quiz2Absent: boolean; finalExamAbsent: boolean; updatedAt?:string|null; updatedBy?:string|null };
const years = ['2024-2025', '2025-2026', '2026-2027'];

export default function AbsentMarkingManager({ mode, embedded = false, filters }: { mode: 'admin' | 'teacher'; embedded?: boolean; filters?: { teacherId: string; classId: string; subjectId: string; academicYear: string; semester: string } }) {
  const admin = mode === 'admin';
  useAdminFeature('studentMarks', admin);
  const rtl = useLocale() === 'ar';
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [teacherId, setTeacherId] = useState('');
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [semester, setSemester] = useState<string>(SEMESTERS[0]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadedKey, setLoadedKey] = useState('');
  const text = useCallback((en: string, ar: string) => rtl ? ar : en, [rtl]);
  const selectedTeacher = teachers.find((teacher) => teacher.id === teacherId);
  const classes = selectedTeacher?.classes ?? [];
  const subjects = selectedTeacher?.subjects ?? [];
  const selectedClass = classes.find((item) => item.id === classId);
  const selectedSubject = subjects.find((item) => item.id === subjectId);

  useEffect(() => {
    if (!filters) return;
    setTeacherId(filters.teacherId); setClassId(filters.classId); setSubjectId(filters.subjectId); setAcademicYear(filters.academicYear); setSemester(filters.semester);
  }, [filters]);

  useEffect(() => {
    let active = true;
    void fetch('/api/student-marks/options', { cache: 'no-store' }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const loaded = admin ? data.teachers ?? [] : data.teacher ? [data.teacher] : [];
      if (!active) return;
      setTeachers(loaded);
      if (!admin && loaded[0]) setTeacherId(loaded[0].id);
    }).catch((error) => { if (active) toast.error(error instanceof Error ? error.message : text('Could not load assignments.', 'تعذر تحميل التعيينات.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [admin, text]);

  const currentKey = JSON.stringify([teacherId, classId, subjectId, academicYear, semester]);
  useEffect(() => {
    setStudents([]); setLoadedKey('');
    if (!teacherId || !classId || !subjectId) return;
    const query = new URLSearchParams({ teacherId, classId, subjectId, academicYear, semester });
    let active = true;
    void fetch(`/api/absences?${query}`, { cache: 'no-store' }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (active) { setStudents(data.students ?? []); setLoadedKey(currentKey); }
    }).catch((error) => { if (active) toast.error(error instanceof Error ? error.message : text('Could not load absences.', 'تعذر تحميل حالات الغياب.')); });
    return () => { active = false; };
  }, [currentKey, teacherId, classId, subjectId, academicYear, semester, text]);

  const absentCount = useMemo(() => ({
    first: students.filter((student) => student.quiz1Absent).length,
    second: students.filter((student) => student.quiz2Absent).length,
    final: students.filter((student) => student.finalExamAbsent).length,
  }), [students]);
  function toggle(studentId: string, key: 'quiz1Absent' | 'quiz2Absent' | 'finalExamAbsent') {
    setStudents((current) => current.map((student) => student.id === studentId ? { ...student, [key]: !student[key] } : student));
  }
  async function save() {
    if (!classId || !subjectId || loadedKey !== currentKey) return;
    setBusy(true);
    try {
      const response = await fetch('/api/quiz-marks', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ absenceOnly: true, teacherId, classId, subjectId, academicYear, semester, students: students.map((student) => ({ studentId: student.id, firstQuizAbsent: student.quiz1Absent, secondQuizAbsent: student.quiz2Absent, finalExamAbsent: student.finalExamAbsent })) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      announceSchoolDataUpdated();
      toast.success(text(`Absence status saved for ${result.saved} students.`, `تم حفظ الغياب لـ ${result.saved} طالبًا.`));
    } catch (error) { toast.error(error instanceof Error ? error.message : text('Could not save absence status.', 'تعذر حفظ حالات الغياب.')); }
    finally { setBusy(false); }
  }

  const selectClass = 'mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800';
  const Root = embedded ? 'div' : 'main';
  return <Root dir={rtl ? 'rtl' : 'ltr'} className={embedded ? 'w-full' : 'mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-7 xl:px-10'}>
    <header className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7"><p className="text-xs font-black uppercase tracking-[.16em] text-red-800">{text('ASSESSMENT ATTENDANCE', 'حضور التقييمات')}</p><div className="mt-2 flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-black text-slate-900 sm:text-3xl">{text('Absent Marking', 'تسجيل الغياب')}</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">{text('Mark absence separately for Quiz 1, Quiz 2, and the Final Exam. Absent marks are excluded from calculations.', 'سجّل الغياب لكل اختبار بصورة مستقلة. لا تُحتسب حالات الغياب كدرجة صفر في الحسابات.')}</p></div><button type="button" disabled={busy || !students.length || loadedKey !== currentKey} onClick={() => void save()} className="rounded-xl bg-[#222831] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? text('Saving…', 'جارٍ الحفظ…') : text('Save changes', 'حفظ التغييرات')}</button></div></header>
    <section className={`${embedded ? 'hidden' : 'mt-5 grid'} gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2 xl:grid-cols-5`}>
      {admin && <label className="text-xs font-bold text-slate-600">{text('Teacher', 'المعلم')}<select className={selectClass} value={teacherId} onChange={(event) => { setTeacherId(event.target.value); setClassId(''); setSubjectId(''); }}><option value="">{text('Choose teacher', 'اختر المعلم')}</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></label>}
      <label className="text-xs font-bold text-slate-600">{text('Class', 'الفصل')}<select className={selectClass} value={classId} onChange={(event) => setClassId(event.target.value)}><option value="">{text('Choose class', 'اختر الفصل')}</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">{text('Subject', 'المادة')}<select className={selectClass} value={subjectId} onChange={(event) => setSubjectId(event.target.value)}><option value="">{text('Choose subject', 'اختر المادة')}</option>{subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">{text('Academic year', 'السنة الدراسية')}<select className={selectClass} value={academicYear} onChange={(event) => setAcademicYear(event.target.value)}>{years.map((year) => <option key={year}>{year}</option>)}</select></label>
      <label className="text-xs font-bold text-slate-600">{text('Semester', 'الفصل الدراسي')}<select className={selectClass} value={semester} onChange={(event) => setSemester(event.target.value)}>{SEMESTERS.map((term) => <option key={term}>{term}</option>)}</select></label>
    </section>
    {classId && subjectId && <section className="mt-4 grid gap-3 sm:grid-cols-3"><Stat title={text('Quiz 1 absent', 'غياب الاختبار الأول')} count={absentCount.first} total={students.length}/><Stat title={text('Quiz 2 absent', 'غياب الاختبار الثاني')} count={absentCount.second} total={students.length}/><Stat title={text('Final Exam absent', 'غياب الاختبار النهائي')} count={absentCount.final} total={students.length}/></section>}
    <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4"><h2 className="font-bold text-slate-900">{selectedClass?.name ?? text('Student list', 'قائمة الطلاب')} {selectedSubject ? `· ${selectedSubject.name}` : ''}</h2><p className="mt-1 text-xs text-slate-500">{text('Use the checkboxes to mark or clear an absence. The change is attributed to your account.', 'استخدم المربعات لتسجيل الغياب أو إلغائه. يُحفظ التعديل باسم حسابك.')}</p></div>{loading ? <p className="px-5 py-10 text-center text-sm text-slate-500">{text('Loading assigned classes…', 'جارٍ تحميل الفصول المسندة…')}</p> : !classId || !subjectId ? <p className="px-5 py-10 text-center text-sm text-slate-500">{text('Choose a class and subject to list students.', 'اختر الفصل والمادة لعرض الطلاب.')}</p> : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead className="bg-slate-50 text-xs font-bold text-slate-600"><tr><th className="px-5 py-3 text-start">{text('Student', 'الطالب')}</th><th className="px-4 py-3 text-center">{text('Absent — Quiz 1', 'غائب — الاختبار الأول')}</th><th className="px-4 py-3 text-center">{text('Absent — Quiz 2', 'غائب — الاختبار الثاني')}</th><th className="px-4 py-3 text-center">{text('Absent — Final Exam', 'غائب — الاختبار النهائي')}</th></tr></thead><tbody className="divide-y divide-slate-100">{students.map((student) => <tr key={student.id} className="hover:bg-slate-50"><th className="px-5 py-3.5 text-start font-semibold text-slate-900">{student.name}{student.updatedAt&&<span className="mt-1 block text-[10px] font-normal text-slate-500">{text('Last updated','آخر تعديل')}: {student.updatedBy??'—'} · {new Date(student.updatedAt).toLocaleString(rtl?'ar-SA':'en-GB')}</span>}</th>{(['quiz1Absent', 'quiz2Absent', 'finalExamAbsent'] as const).map((key) => <td key={key} className="px-4 py-3.5 text-center"><input type="checkbox" aria-label={`${student.name} ${key}`} checked={student[key]} onChange={() => toggle(student.id, key)} className="h-4 w-4 accent-amber-600" /></td>)}</tr>)}</tbody></table></div>}</section>
  </Root>;
}

function Stat({ title, count, total }: { title: string; count: number; total: number }) { return <article className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4"><p className="text-xs font-bold text-amber-900">{title}</p><p className="mt-1 text-2xl font-black text-slate-900">{count}<span className="ms-1 text-sm font-semibold text-slate-500">/ {total}</span></p></article>; }
