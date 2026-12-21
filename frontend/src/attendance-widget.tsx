import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { displayTime, duration, query } from './api';
import type { AttendanceRecord, Page, Today } from './api';
import { LoadError, Loading, useResource } from './ui';

function useClock(interval: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      timer = window.setTimeout(update, interval - current % interval);
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', update); };
  }, [interval]);
  return now;
}
export const useMinuteClock = () => useClock(60_000);

const wib = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fullDate = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'full' });
const shortDate = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const weekday = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', weekday: 'short' });
const midnight = (date: string) => Date.parse(`${date}T00:00:00Z`);
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const day = 86_400_000;
const clock = (value: string) => value.replace(':', '.');
export const wibClock = (time: number) => clock(wib.format(time));
export const wibDate = (time: number) => fullDate.format(time);
const digitalClock = new Intl.DateTimeFormat('id-ID', {timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});

export function WorkdayClock() {
  const now = useClock(1000);
  return <aside className="workday-clock" aria-label="Jam digital Waktu Indonesia Barat">
    <span>Jam Jakarta <small>WIB</small></span>
    <time dateTime={new Date(now).toISOString()}>{digitalClock.format(now).replaceAll(':','.')}</time>
  </aside>;
}

function minutesBetween(start: string, end: number) {
  return Math.floor(Math.max(0, end - Date.parse(start)) / 60_000);
}

function hoursMinutes(minutes: number) {
  return `${Math.floor(minutes / 60)}j ${String(minutes % 60).padStart(2, '0')}m`;
}

export function AttendanceWidget({ data, children }: { data: Today; children: ReactNode }) {
  const start = data.attendance?.checkInAt;
  const now = useMinuteClock();
  const finish = data.attendance?.checkOutAt;
  const schedule = data.schedule;
  const target = data.countdownCheckOut ?? schedule?.checkOut;
  const to = target ? Date.parse(`${data.businessDate}T${target}:00+07:00`) : 0;
  const startTime = start ? Date.parse(start) : NaN;
  const remaining = start && target ? Math.max(0, Math.ceil((to - Math.max(startTime, now)) / 60_000)) : null;
  const progress = !finish && remaining !== null ? remaining === 0 ? 100 : Math.min(100, Math.max(0, ((now - startTime) / (to - startTime)) * 100)) : null;
  const dialValue = finish ? (start ? hoursMinutes(minutesBetween(start, Date.parse(finish))) : 'Selesai')
    : !start ? 'Siap mulai?' : remaining === null ? 'Belum ada jadwal' : remaining === 0 ? 'Waktunya pulang' : hoursMinutes(remaining);
  const dialLabel = finish ? 'Durasi absensi' : !start ? 'Check-in untuk mulai hitung mundur' : remaining === null ? 'Jadwal check-out belum diatur'
    : remaining === 0 ? 'Jadwal check-out sudah tiba' : 'Sisa waktu menuju check-out';
  const late = data.attendance?.lateSeconds ?? 0;
  return <section className="work-widget" aria-labelledby="work-widget-title">
    <div className="work-head"><h2 id="work-widget-title">{finish ? 'Absensi selesai' : start ? 'Menuju check-out' : 'Belum check-in'}</h2>
      {start && !finish ? target && <span>Check-out pukul {clock(target)} WIB</span> : schedule && <span>Jadwal {clock(schedule.checkIn)}–{clock(schedule.checkOut)} WIB</span>}</div>
    <div className={`work-dial${progress === null ? ' no-ring' : ''}`}>
      {progress !== null && <svg viewBox="0 0 200 200" aria-hidden="true"><circle className="work-track" cx="100" cy="100" r="91"/><circle className="work-progress" cx="100" cy="100" r="91" pathLength="100" strokeDasharray={`${progress} 100`} opacity={progress > 0 ? 1 : 0}/></svg>}
      <div className="work-dial-text"><strong className={!finish && (remaining === 0 || remaining === null) ? 'work-dial-message' : undefined}>{dialValue}</strong><span>{dialLabel}</span></div>
    </div>
    {progress !== null && <p className="work-ring-note">Check-out lebih awal tetap bisa dicatat.</p>}
    <dl className="work-facts"><div><dt>Check-in</dt><dd>{start ? displayTime(start) : 'Belum tercatat'}{late > 0 && <span className="work-late">Terlambat {duration(late)}</span>}</dd></div>
      <div><dt>Check-out</dt><dd>{finish ? displayTime(finish) : 'Belum tercatat'}</dd></div></dl>
    {children}
  </section>;
}

export function AttendanceWidgetsHistory({ businessDate }: { businessDate: string }) {
  const previousDay = midnight(businessDate) - day;
  const currentDay = midnight(businessDate);
  const monday = currentDay - ((new Date(currentDay).getUTCDay() + 6) % 7 + 7) * day;
  const weekEnd = monday + 6 * day;
  const weekly = useResource<Page<AttendanceRecord>>(`/attendances/me/history${query({ from: iso(monday), to: iso(weekEnd), limit: 7 })}`);
  const recent = useResource<Page<AttendanceRecord>>(`/attendances/me/history${query({ to: iso(previousDay), limit: 3 })}`);
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = monday + day * index;
    const record = weekly.data?.items.find(item => item.businessDate === iso(date));
    const minutes = record?.checkOutAt ? minutesBetween(record.checkInAt, Date.parse(record.checkOutAt)) : null;
    return { date, minutes };
  });
  const max = Math.max(1, ...week.map(item => item.minutes ?? 0));

  return <aside className="panel work-history" aria-label="Ringkasan riwayat absensi">
    <section><h2>Durasi absensi minggu lalu</h2><p className="muted work-range">{shortDate.format(monday)} – {shortDate.format(weekEnd)} {new Date(weekEnd).getUTCFullYear()}</p>
    {weekly.error ? <LoadError message={weekly.error} retry={weekly.reload}/> : !weekly.data ? <Loading/> : !week.some(item => item.minutes !== null) ?
      <p className="muted work-chart-empty">Belum ada catatan check-in dan check-out lengkap pada periode ini.</p> : <>
      <ul className="work-chart" aria-label="Durasi absensi per hari">{week.map(({ date, minutes }) => <li key={date}>
        <span className="work-column" aria-hidden="true">{minutes === null ? <i className="work-no-data"/> : <i className="work-bar" style={{ height: `${Math.max(1, minutes / max * 100)}%` }} />}</span>
        <span aria-hidden="true">{weekday.format(date)}</span><span className="work-chart-value"><span className="work-sr">{weekday.format(date)}: </span>{minutes === null ? <span><span aria-hidden="true">—</span><span className="work-sr">Tidak ada data</span></span> : hoursMinutes(minutes)}</span>
      </li>)}</ul>
      <p className="muted work-chart-note">Garis pendek: tidak ada catatan lengkap.</p>
    </>}</section>
    <section className="work-recent"><h2>Riwayat terakhir</h2>
      {recent.error ? <LoadError message={recent.error} retry={recent.reload}/> : !recent.data ? <Loading/> : !recent.data.items.length ? <p className="muted">Belum ada riwayat sebelum hari ini.</p> :
        <ul>{recent.data.items.map(row => <li key={row.id}><Link to={`/portal/self/history/${row.id}`}><span>{weekday.format(midnight(row.businessDate))}, {shortDate.format(midnight(row.businessDate))}</span><span><strong>{wibClock(Date.parse(row.checkInAt))}</strong>{row.checkOutAt ? ` – ${wibClock(Date.parse(row.checkOutAt))}` : ' · Belum check-out'}</span><ArrowRight size={14} aria-hidden="true"/></Link></li>)}</ul>}
      <Link className="work-all" to="/portal/self/history">Lihat semua riwayat <ArrowRight size={15} aria-hidden="true"/></Link>
    </section>
  </aside>;
}
