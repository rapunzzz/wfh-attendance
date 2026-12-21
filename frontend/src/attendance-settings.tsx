import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, Clock3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Schedule } from './api';
import { displayDate } from './api';
import { useSession } from './session';
import { Feedback,Field,LoadError,Loading,PageTitle,errorText,notify,useResource } from './ui';

type Rule=Schedule & {effectiveDate:string};
type Settings={current:Rule|null;pending:Rule|null;effectiveDate:string};

export function AttendanceSettings(){
  const {data,error,reload}=useResource<Settings>('/attendances/rules');
  return <><Link className="back-link" to="/portal/hr/attendance"><ArrowLeft size={16}/>Monitoring absensi</Link><PageTitle title="Aturan absensi" description="Jadwal global untuk seluruh karyawan · Waktu Indonesia Barat"/>{error?<LoadError message={error} retry={reload}/>:data?<RuleForm settings={data} reload={reload}/>:<Loading/>}</>;
}

function RuleForm({settings,reload}:{settings:Settings;reload:()=>void}){
  const {api}=useSession();const initial=settings.pending??settings.current;
  const [checkIn,setIn]=useState(initial?.checkIn??'08:00'),[checkOut,setOut]=useState(initial?.checkOut??'17:00'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const cutoffMinutes=Math.min(1439,Number(checkIn.slice(0,2))*60+Number(checkIn.slice(3))+5);
  const cutoff=checkIn?`${String(Math.floor(cutoffMinutes/60)).padStart(2,'0')}.${String(cutoffMinutes%60).padStart(2,'0')}`:'—';
  async function save(e:FormEvent){e.preventDefault();if(busy)return;if(checkIn>=checkOut){setError('Jadwal pulang harus setelah jadwal masuk pada hari yang sama.');return;}setBusy(true);setError('');try{const r=await api<{effectiveDate:string}>('/attendances/rules',{method:'PUT',body:{checkIn,checkOut}});notify(`Jadwal disimpan untuk ${displayDate(r.effectiveDate)}.`);reload();}catch(err){setError(errorText(err));}finally{setBusy(false);}}
  return <div className="detail-layout"><form className="panel padded rule-form" onSubmit={save}><h2>Jadwal berikutnya</h2><p className="muted">Aturan check-in berlaku mulai {displayDate(settings.effectiveDate)} pukul 00.00 WIB. Jadwal pulang langsung dipakai untuk countdown absensi hari ini yang belum check-out.</p>{error&&<Feedback>{error}</Feedback>}<div className="form-grid"><Field label="Jadwal masuk"><input type="time" required value={checkIn} onChange={e=>setIn(e.target.value)}/></Field><Field label="Jadwal pulang"><input type="time" required value={checkOut} onChange={e=>setOut(e.target.value)}/></Field></div><p className="rule-example"><Clock3 size={16}/> Check-in sampai <strong>{cutoff} WIB</strong> tidak menambah total keterlambatan.</p><div className="form-actions"><button className="button primary" disabled={busy}>{busy?'Menyimpan…':'Simpan jadwal'}</button></div></form><section className="panel padded"><h2>Jadwal yang berlaku</h2><p>{settings.current?`${settings.current.checkIn.replace(':','.')} masuk · ${settings.current.checkOut.replace(':','.')} pulang (WIB)`:'Belum ada aturan aktif.'}</p>{settings.pending&&<Feedback kind="info">Jadwal {settings.pending.checkIn}–{settings.pending.checkOut} WIB sudah tersimpan untuk {displayDate(settings.pending.effectiveDate)}.</Feedback>}<p className="muted">Toleransi check-in 5 menit. Check-out mencatat jam aktual tanpa penalti. Catatan yang sudah tersimpan tidak berubah.</p></section></div>;
}
