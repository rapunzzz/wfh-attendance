import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowRight, ImageOff, RefreshCw } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, displayDate, displayTime, duration, query } from './api';
import type { AttendanceRecord, EvidenceEvent, Page, Today } from './api';
import { useSession } from './session';
import { DataTable, Feedback, Field, LoadError, Loading, PageTitle, Pagination, Status, errorText, notify, useResource } from './ui';
import { CameraCapture } from './camera';
import { AttendanceWidget, AttendanceWidgetsHistory, wibDate } from './attendance-widget';
import { useLoadingMinimum, WorkdayLoading } from './workday-loading';

export function TodayPage() {
  const { data:fresh, error, reload } = useResource<Today>('/attendances/me/today');
  const ready = useLoadingMinimum();
  const [previous,setPrevious]=useState<Today>();const data=fresh??previous;
  const uncertain=useRef<{date:string;action:EvidenceEvent}|null>(null);
  const [notice, setNotice] = useState<{ text: string; kind: 'success' | 'error' }>();
  useEffect(()=>{if(!fresh)return;setPrevious(fresh);const attempted=uncertain.current;if(attempted){uncertain.current=null;if(fresh.businessDate===attempted.date&&(attempted.action==='check-in'?!!fresh.attendance?.checkInAt:!!fresh.attendance?.checkOutAt)){setNotice({text:'Absensi sudah tercatat di server.',kind:'success'});}}},[fresh]);

  useEffect(() => {
    if (!data) return;
    const shifted = new Date(Date.now() + 7 * 60 * 60 * 1000);
    const midnight = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + 1) - 7 * 60 * 60 * 1000;
    const timer = window.setTimeout(reload, Math.max(0, midnight - Date.now() + 250));
    return () => window.clearTimeout(timer);
  }, [data, reload]);

  return <>
    <PageTitle title="Absensi hari ini" description={data ? `${wibDate(Date.parse(`${data.businessDate}T00:00:00+07:00`))} · Waktu Indonesia Barat` : 'Waktu Indonesia Barat'}
      action={<button className="button secondary" onClick={reload}><RefreshCw size={16} /> Muat ulang</button>} />
    {notice && <Feedback kind={notice.kind}>{notice.text}</Feedback>}
    {ready && error && <LoadError message={error} retry={reload} />}
    {!ready || (!data && !error) ? <WorkdayLoading label="Menyiapkan absensi hari ini…"/> : data && <div className="work-dashboard">
      <AttendanceWidget data={data}>
      {data.status === 'COMPLETED' ? <div className="work-action">{data.attendance && <Link className="button work-cta" to={`/portal/self/history/${data.attendance.id}`}>Lihat bukti absensi <ArrowRight size={15}/></Link>}</div> :
        <AttendanceCapture key={`${data.businessDate}-${data.status}`} checking={!fresh} action={data.status === 'CHECKED_IN' ? 'check-out' : 'check-in'}
          report={(value, refresh) => { setNotice(value); if(value.kind==='success')notify(value.text);if (refresh){if(value.kind==='error')uncertain.current={date:data.businessDate,action:data.status==='CHECKED_IN'?'check-out':'check-in'};reload();} }} />}
      </AttendanceWidget>
      <AttendanceWidgetsHistory businessDate={data.businessDate}/>
    </div>}
  </>;
}

function AttendanceCapture({ action, checking, report }: { action: EvidenceEvent; checking:boolean; report: (value: { text: string; kind: 'success' | 'error' }, refresh: boolean) => void }) {
  const { api } = useSession();
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [generation,setGeneration]=useState(0);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function submit() {
    if (busy || checking || !photo) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    try {
      const body = new FormData();
      body.set('photo', photo, 'attendance.jpg');
      await api<Today>(`/attendances/${action}`, { method: 'POST', body, signal: controller.signal });
      if (!controller.signal.aborted) report({ text: `${action === 'check-in' ? 'Check-in' : 'Check-out'} berhasil dicatat.`, kind: 'success' }, true);
    } catch (error) {
      if(error instanceof ApiError&&['PHOTO_MUST_BE_DISTINCT','PHOTO_TOO_LARGE','UNSUPPORTED_IMAGE'].includes(error.code)){setPhoto(null);setGeneration(g=>g+1);}
      if (!controller.signal.aborted) report({ text: errorText(error), kind: 'error' },
        error instanceof ApiError && (error.status === 0 || error.status >= 500 || ['ALREADY_CHECKED_IN', 'ALREADY_CHECKED_OUT', 'CHECK_IN_REQUIRED'].includes(error.code)));
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  return <section className="work-action" aria-label={`Foto ${action}`}>
    <CameraCapture key={generation} onCapture={setPhoto} disabled={busy||checking} startLabel={`${action === 'check-in' ? 'Check-in' : 'Check-out'} dengan foto`} />
    {photo&&<div className="form-actions"><button className="button work-cta" onClick={() => void submit()} disabled={busy || checking}>{checking?'Memeriksa status…':busy ? 'Mengirim…' : `Kirim ${action}`}</button></div>}
  </section>;
}

export function AttendanceList({ hr = false }: { hr?: boolean }) {
  const [params, setParams] = useSearchParams();
  const [filterError, setFilterError] = useState('');
  const summary=hr&&params.get('view')==='lateness';
  const endpoint = hr ? '/attendances' : '/attendances/me/history';
  const to = params.get('to') ?? '';
  const from = params.get('from') ?? '';
  const search = hr ? params.get('search') ?? '' : '';
  const department = hr ? params.get('department') ?? '' : '';
  const status = hr ? params.get('status') ?? '' : '';
  const pageValue = Number(params.get('page'));
  const page = Number.isInteger(pageValue) && pageValue > 0 && pageValue <= 100_000 ? pageValue : 1;
  const args=query({ page, from, to, search, department, status });
  const path = hr ? '/portal/hr/attendance' : '/portal/self/history';

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entries = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const [key, value] of entries) if (String(value).trim()) next.set(key, String(value).trim());
    if (next.get('from') && next.get('to') && next.get('from')! > next.get('to')!) {
      setFilterError('Tanggal akhir harus sama dengan atau sesudah tanggal awal.'); return;
    }
    if(summary)next.set('view','lateness');
    setFilterError(''); setParams(next);
  }

  return <>
    <PageTitle title={hr ? 'Monitoring absensi' : 'Riwayat absensi'}
      description={hr ? 'Tinjau waktu, bukti foto, dan keterlambatan check-in.' : 'Lihat catatan dan bukti foto absensi Anda.'} action={hr&&<Link className="button secondary" to="/portal/hr/attendance/rules">Aturan absensi</Link>} />
    {hr&&<div className="attendance-switch" aria-label="Tampilan monitoring">{[false,true].map(value=><button key={Number(value)} className="button secondary" aria-pressed={summary===value} onClick={()=>{const next=new URLSearchParams(params);next.delete('page');if(value)next.set('view','lateness');else next.delete('view');setParams(next);}}>{value?'Rekap keterlambatan':'Catatan harian'}</button>)}</div>}
    <form className="panel padded filters" onSubmit={apply} key={[hr, from, to, search, department, status].join('|')}>
      {filterError && <Feedback>{filterError}</Feedback>}
      <div className="filter-grid">
        {hr && <Field label="Cari catatan"><input name="search" type="search" defaultValue={search} maxLength={120} placeholder="Nama, nomor, departemen" /></Field>}
        {hr && <Field label="Departemen"><input name="department" defaultValue={department} maxLength={100} placeholder="Semua departemen" /></Field>}
        {hr && <Field label="Status"><select name="status" defaultValue={status}><option value="">Semua status</option><option value="CHECKED_IN">Sudah check-in</option><option value="COMPLETED">Selesai</option><option value="INCOMPLETE">Tidak lengkap</option></select></Field>}
        <Field label="Dari tanggal"><input type="date" name="from" defaultValue={from} /></Field><Field label="Sampai tanggal"><input type="date" name="to" defaultValue={to} /></Field>
      </div><div className="form-actions"><button type="reset" className="button secondary" onClick={() => { setFilterError(''); setParams(summary?{view:'lateness'}:{}); }}>Reset</button><button className="button primary">Terapkan filter</button></div>
    </form>
    {summary?<LateSummary args={args} onPage={setPage}/>:<DailyRecords args={args} endpoint={endpoint} hr={hr} path={path} filters={params.toString()} onPage={setPage}/>}
  </>;

  function setPage(next:number){const updated=new URLSearchParams(params);updated.set('page',String(next));setParams(updated);}
}

function LateSummary({args,onPage}:{args:string;onPage:(page:number)=>void}){
  const {data,error,reload}=useResource<Page<{id:string;employeeName:string;employeeNumber:string;incidents:number;lateSeconds:number}>>(`/attendances/lateness${args}`);
  return <section className="panel"><div className="panel-heading"><div><h2>Rekap keterlambatan</h2><p className="muted">Total check-in setelah toleransi 5 menit, sesuai filter yang diterapkan.</p></div></div>{error?<LoadError message={error} retry={reload}/>:!data?<Loading/>:<><DataTable rows={data.items} empty="Tidak ada keterlambatan dalam cakupan filter." columns={[{label:'Karyawan',render:r=><><strong>{r.employeeName}</strong><small className="cell-note">{r.employeeNumber}</small></>},{label:'Jumlah kejadian',render:r=>r.incidents},{label:'Total keterlambatan',render:r=><strong>{duration(r.lateSeconds)}</strong>}]} /><Pagination data={data} onPage={onPage}/></>}</section>;
}

function DailyRecords({args,endpoint,hr,path,filters,onPage}:{args:string;endpoint:string;hr:boolean;path:string;filters:string;onPage:(page:number)=>void}){
  const {data,error,reload}=useResource<Page<AttendanceRecord>>(`${endpoint}${args}`);
  return <section className="panel"><div className="panel-heading"><h2>Catatan absensi</h2>{data && <small className="muted">{data.total} catatan</small>}</div>
      {error ? <LoadError message={error} retry={reload} /> : !data ? <Loading /> : <>
        <DataTable rows={data.items} empty="Tidak ada catatan absensi untuk filter ini." columns={[
          { label: 'Tanggal', render: (row) => <Link className="row-link" to={`${path}/${row.id}`} state={{search:filters}}>{displayDate(row.businessDate)}</Link> },
          ...(hr ? [{ label: 'Karyawan', render: (row: AttendanceRecord) => <>{row.employeeName}<small className="muted cell-note">{row.employeeNumber} · {row.department}</small></> }] : []),
          { label: 'Check-in', render: (row) => <>{displayTime(row.checkInAt)}{!!row.lateSeconds&&<small className="cell-note"><span className="badge amber">Telat {duration(row.lateSeconds)}</span></small>}</> },
          { label: 'Check-out', render: (row) => displayTime(row.checkOutAt) },
          { label: 'Status', render: (row) => <Status value={row.status} /> },
        ]} />
        <Pagination data={data} onPage={onPage} />
      </>}
    </section>;
}

export function AttendanceDetail({ hr = false }: { hr?: boolean }) {
  const {state}=useLocation();const suffix=typeof state?.search==='string'&&state.search?'?'+state.search:'';
  const { id = '' } = useParams();
  const { data, error, reload } = useResource<AttendanceRecord>(`/attendances/${encodeURIComponent(id)}`);
  return <>
    <Link className="back-link" to={(hr ? '/portal/hr/attendance' : '/portal/self/history')+suffix}><ArrowLeft size={16} /> Kembali ke {hr ? 'monitoring' : 'riwayat'}</Link>
    <PageTitle title={data ? displayDate(data.businessDate) : 'Detail absensi'} description={data ? `${data.employeeName} · ${data.employeeNumber} · ${data.department}` : undefined}
      action={data && <Status value={data.status} />} />
    {!!data?.lateSeconds&&<Feedback kind="info">Check-in terlambat {duration(data.lateSeconds)} setelah toleransi 5 menit.</Feedback>}
    {error ? <LoadError message={error} retry={reload} /> : !data ? <Loading /> : <div className="evidence-grid">
      <EvidenceCard key={`${id}-in`} id={id} event="check-in" time={data.checkInAt} available={data.hasCheckInEvidence} />
      <EvidenceCard key={`${id}-out`} id={id} event="check-out" time={data.checkOutAt} available={data.hasCheckOutEvidence} />
    </div>}
  </>;
}

function EvidenceCard({ id, event, available, time }: { id: string; event: EvidenceEvent; available: boolean; time: string | null }) {
  const { api } = useSession();
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const title = event === 'check-in' ? 'Check-in' : 'Check-out';
  useEffect(() => {
    if (!available) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void api<Blob>(`/attendances/${encodeURIComponent(id)}/evidence/${event}`, { binary: true, signal: controller.signal }).then((blob) => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch((error: unknown) => { if (!controller.signal.aborted) setError(errorText(error)); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [api, id, event, available, revision]);

  return <section className="panel padded evidence-card"><div className="section-row"><h2>{title}</h2><span className="muted">{displayTime(time)}</span></div>
    {!available ? <div className="empty"><ImageOff size={28} /> Belum ada foto.</div> : error ?
      <LoadError message={error} retry={() => { setError(''); setUrl(''); setRevision((value) => value + 1); }} /> : !url ? <Loading /> :
      <><img className="evidence-photo" src={url} alt={`Bukti foto ${event}`} onError={() => { setUrl(''); setError('Foto tidak bisa ditampilkan.'); }} />
        <a className="button secondary" href={url} download={`${event}.jpg`}><ArrowDownToLine size={16} /> Unduh foto</a></>}
  </section>;
}
