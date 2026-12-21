import { StrictMode, useEffect, useId, useState } from 'react';
import type { FormEvent, InputHTMLAttributes } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Bell, BriefcaseBusiness, Building2, CalendarCheck2, CalendarDays, Check, ChevronDown, ChevronRight, ClipboardList, Eye, EyeOff, LayoutGrid, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Sun, UsersRound, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Role } from './api';
import { SessionProvider, homeFor, useSession } from './session';
import { Feedback, Field, PageTitle, errorText } from './ui';
import { EmployeeDirectory, EmployeeDetails, EmployeeForm, Overview } from './employees';
import { MasterPage } from './catalog';
import { AttendanceDetail, AttendanceList, TodayPage } from './attendance';
import { AttendanceSettings } from './attendance-settings';
import { useMinuteClock, wibClock, wibDate, WorkdayClock } from './attendance-widget';
import { waitForLoading, WorkdayLoading } from './workday-loading';
import './style.css';
import './workday.css';

function Brand(){return <span className="brand"><span className="brand-icon"><CalendarCheck2 size={21}/></span><strong>WFH Attendance</strong></span>;}
function getTheme(){try{const v=localStorage.getItem('wfh-theme');if(v==='light'||v==='dark')return v;}catch{/* storage is optional */}return matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}
function ThemeToggle(){const [theme,setTheme]=useState(getTheme);useEffect(()=>{const media=matchMedia('(prefers-color-scheme: dark)');const sync=()=>setTheme(getTheme());media.addEventListener('change',sync);window.addEventListener('storage',sync);return()=>{media.removeEventListener('change',sync);window.removeEventListener('storage',sync);};},[]);useEffect(()=>{document.documentElement.dataset.theme=theme;},[theme]);
  const label=theme==='dark'?'Gunakan tema terang':'Gunakan tema gelap';return <button className="icon-button" aria-label={label} title={label} onClick={()=>{const next=theme==='dark'?'light':'dark';try{localStorage.setItem('wfh-theme',next);}catch{/* apply for this view */}setTheme(next);}}>{theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</button>;}
document.documentElement.dataset.theme=getTheme();

function PasswordInput({label,hint,...props}:InputHTMLAttributes<HTMLInputElement>&{label:string;hint?:string}) {
  const id=useId();
  const [show,setShow]=useState(false);
  return <div className="field"><label htmlFor={id}>{label}</label><div className="red-password">
    <input {...props} id={id} type={show?'text':'password'} spellCheck={false} autoCapitalize="none" aria-describedby={hint?`${id}-hint`:undefined}/>
    <button type="button" aria-controls={id} aria-label={`${show?'Sembunyikan':'Tampilkan'} ${label.toLowerCase()}`} onClick={()=>setShow(!show)}>{show?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}</button>
  </div>{hint&&<small id={`${id}-hint`}>{hint}</small>}</div>;
}

function SignIn(){const {session,notice,signIn}=useSession();const [error,setError]=useState(''),[phase,setPhase]=useState<'idle'|'checking'|'opening'>('idle');const now=useMinuteClock();if(session&&phase==='idle')return <Navigate to={homeFor(session.user.role)} replace/>;
  async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(phase!=='idle')return;const f=new FormData(e.currentTarget);setPhase('checking');setError('');try{await signIn(String(f.get('email')),String(f.get('password')));setPhase('opening');await waitForLoading(performance.now());}catch(err){setError(errorText(err));}finally{setPhase('idle');}}
  return (
    <main className="red-login">
      <div className="red-login-card" inert={phase === "opening"}>
        <aside className="red-login-clock" aria-label="Waktu Indonesia Barat">
          <strong>WFH Attendance</strong>
          <div>
            <time dateTime={new Date(now).toISOString()}>{wibClock(now)}</time>
            <span>{wibDate(now)} · WIB</span>
          </div>
          <blockquote className="red-login-quote">
            <p>{'"Stay Hungry, Stay Foolish."'}</p>
            <footer>~ Steve Jobs</footer>
          </blockquote>
        </aside>
        <section className="auth-form red-login-form">
          <div className="red-login-tools">
            <ThemeToggle />
          </div>
          <PageTitle title="Masuk" description="Gunakan akun kerja Anda untuk melanjutkan." />
          {notice && <Feedback kind="info">{notice}</Feedback>}
          {error && <Feedback>{error}</Feedback>}
          <form onSubmit={submit} aria-busy={phase === "checking"}>
            <Field label="Email kerja">
              <input type="email" name="email" autoComplete="username" placeholder="nama@perusahaan.com" required maxLength={254} readOnly={phase !== "idle"} />
            </Field>
            <PasswordInput label="Password" name="password" autoComplete="current-password" required maxLength={256} readOnly={phase !== "idle"} />
            <button className="button primary" disabled={phase !== "idle"}>
              {phase === "checking" ? "Memeriksa akun…" : "Masuk"}
            </button>
          </form>
        </section>
      </div>
      {phase === "opening" && (
        <div className="login-loading-cover">
          <WorkdayLoading label="Menyiapkan portal…" />
        </div>
      )}
    </main>
  );}

function ChangePassword(){const {api,clear,signOut,session}=useSession();const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;const f=new FormData(e.currentTarget);if(f.get('newPassword')!==f.get('confirm')){setError('Konfirmasi password tidak cocok.');return;}if(f.get('newPassword')===f.get('currentPassword')){setError('Password baru harus berbeda dari password sementara.');return;}setBusy(true);setError('');try{await api('/auth/change-password',{method:'POST',body:{currentPassword:f.get('currentPassword'),newPassword:f.get('newPassword')}});clear('Password berhasil diganti. Masuk kembali dengan password baru.');}catch(err){setError(errorText(err));}finally{setBusy(false);}}
  return <main className="red-login"><section className="auth-form red-login-form password-card"><div className="password-card-top"><Brand/><ThemeToggle/></div><PageTitle title="Ganti password sementara" description="Buat password pribadi sebelum membuka portal."/>{error&&<Feedback>{error}</Feedback>}
    <form onSubmit={submit} aria-busy={busy}>
      <input className="work-sr" tabIndex={-1} aria-hidden="true" name="username" autoComplete="username" value={session?.user.email??''} readOnly/>
      <PasswordInput label="Password sementara" name="currentPassword" autoComplete="current-password" required maxLength={256} readOnly={busy}/>
      <PasswordInput label="Password baru" name="newPassword" hint="Minimal 12 karakter." autoComplete="new-password" required minLength={12} maxLength={256} readOnly={busy}/>
      <PasswordInput label="Konfirmasi password baru" name="confirm" autoComplete="new-password" required minLength={12} maxLength={256} readOnly={busy}/>
      <button className="button primary" disabled={busy}>{busy?'Menyimpan…':'Simpan password'}</button><button type="button" className="button quiet" disabled={busy} onClick={()=>void signOut()}>Keluar</button>
    </form></section></main>;}

type Item={label:string;to:string;Icon:LucideIcon};
const hrNav=[{group:'Operasional',items:[{label:'Ringkasan',to:'/portal/hr/overview',Icon:LayoutGrid},{label:'Karyawan',to:'/portal/hr/employees',Icon:UsersRound},{label:'Monitoring absensi',to:'/portal/hr/attendance',Icon:ClipboardList}]},{group:'Master data',items:[{label:'Departemen',to:'/portal/hr/master/departments',Icon:Building2},{label:'Jabatan',to:'/portal/hr/master/positions',Icon:BriefcaseBusiness}]}];
const selfNav=[{group:'Absensi',items:[{label:'Absensi hari ini',to:'/portal/self/attendance',Icon:CalendarCheck2},{label:'Riwayat absensi',to:'/portal/self/history',Icon:CalendarDays}]}];
function Portal(){const {session}=useSession();if(!session)return <Navigate to="/portal/sign-in" replace/>;return session.user.mustChangePassword?<ChangePassword/>:<Shell key={session.user.id}/>;}
function Shell(){const {session,signOut}=useSession();const {pathname}=useLocation();const hr=session!.user.role==='HR_ADMIN';const groups=hr?hrNav:selfNav;
  const [collapsed,setCollapsed]=useState(false),[mobile,setMobile]=useState(false),[popup,setPopup]=useState<'notice'|'account'|null>(null),[messages,setMessages]=useState<string[]>([]),[toast,setToast]=useState('');
  const current=groups.flatMap(g=>g.items as Item[]).find(i=>pathname===i.to||pathname.startsWith(i.to+'/'));
  useEffect(()=>{setMobile(false);setPopup(null);},[pathname]);
  useEffect(()=>{let timer:ReturnType<typeof setTimeout>;const listener=(e:Event)=>{const message=(e as CustomEvent<string>).detail;setMessages(a=>[message,...a].slice(0,12));setToast(message);clearTimeout(timer);timer=setTimeout(()=>setToast(''),4500);};window.addEventListener('wfh-notice',listener);return()=>{clearTimeout(timer);window.removeEventListener('wfh-notice',listener);};},[]);
  useEffect(()=>{const dismiss=(e:KeyboardEvent)=>{if(e.key==='Escape'){setMobile(false);setPopup(null);}};window.addEventListener('keydown',dismiss);return()=>window.removeEventListener('keydown',dismiss);},[]);
  return <div className={`shell ${hr?'':'employee-theme'} ${collapsed?'collapsed':''} ${mobile?'mobile-open':''}`}><a className="skip" href="#main">Lewati ke konten</a><aside className="sidebar" id="portal-nav"><div className="rail-brand"><Link to={homeFor(session!.user.role)} title="WFH Attendance"><Brand/></Link><button className="icon-button mobile-only" aria-label="Tutup navigasi" onClick={()=>setMobile(false)}><X size={17}/></button></div><nav aria-label="Menu portal">{groups.map(g=><div className="nav-group" key={g.group}><h2>{g.group}</h2>{g.items.map(({label,to,Icon})=><NavLink key={to} title={label} aria-label={label} to={to} className={({isActive})=>`nav-item${isActive?' selected':''}`}><Icon size={17}/><span>{label}</span></NavLink>)}</div>)}</nav><button className="rail-collapse" aria-label={collapsed?'Perluas sidebar':'Hide'} onClick={()=>setCollapsed(!collapsed)}>{collapsed?<PanelLeftOpen size={17}/>:<PanelLeftClose size={17}/>}<span>Hide</span></button></aside>
    {mobile&&<button className="scrim" aria-label="Tutup menu" onClick={()=>setMobile(false)}/>}
    <div className="body-area"><header className="topbar"><button className="icon-button mobile-only" aria-controls="portal-nav" aria-expanded={mobile} aria-label="Buka navigasi" onClick={()=>setMobile(!mobile)}><Menu size={18}/></button><nav className="crumb" aria-label="Breadcrumb"><span>{hr?'HRD':'Karyawan'}</span><ChevronRight size={13}/>{current&&pathname!==current.to?<><Link to={current.to}>{current.label}</Link><ChevronRight size={13}/><strong>{pathname.endsWith('/edit')?'Edit':pathname.endsWith('/new')?'Tambah':pathname.endsWith('/rules')?'Aturan':'Detail'}</strong></>:<strong>{current?.label??'Portal'}</strong>}</nav>
    <div className="top-tools" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setPopup(null);}}><ThemeToggle/><button className="icon-button" aria-label="Notifikasi sesi" aria-expanded={popup==='notice'} onClick={()=>setPopup(popup==='notice'?null:'notice')}><Bell size={17}/></button><button className="profile-trigger" aria-label="Menu akun" aria-expanded={popup==='account'} onClick={()=>setPopup(popup==='account'?null:'account')}><span className="avatar">{session!.user.email[0].toUpperCase()}</span><span>{hr?'Admin HRD':'Karyawan'}</span><ChevronDown size={14}/></button>{popup&&<div className="top-popup">{popup==='account'?<><small>Akun aktif</small><strong>{session!.user.email}</strong><button className="button secondary" onClick={()=>void signOut()}><LogOut size={16}/>Keluar</button></>:<><h2>Notifikasi sesi</h2>{messages.length?<ul>{messages.map((m,i)=><li key={i}>{m}</li>)}</ul>:<p>Belum ada pemberitahuan pada sesi ini.</p>}</>}</div>}</div></header>
    <main id="main" tabIndex={-1} className="main-content"><Outlet/></main></div>{!hr&&<WorkdayClock/>}{toast&&<div role="status" className="toast"><Check size={16}/>{toast}</div>}</div>;
}
function RouteMessage({status=404}:{status?:number}){const {session}=useSession();return <section className="route-message"><PageTitle title={status===403?'Akses dibatasi':'Halaman tidak ditemukan'}/><Link className="button secondary" to={session?homeFor(session.user.role):'/portal/sign-in'}>Kembali ke portal</Link></section>;}
function RoleGate({role}:{role:Role}){return useSession().session?.user.role===role?<Outlet/>:<RouteMessage status={403}/>;}
function PortalHome(){const {session}=useSession();return <Navigate to={session?homeFor(session.user.role):'/portal/sign-in'} replace/>;}
function App(){return <Routes><Route path="/" element={<Navigate to="/portal" replace/>}/><Route path="/portal/sign-in" element={<SignIn/>}/><Route path="/portal" element={<Portal/>}><Route index element={<PortalHome/>}/><Route path="hr" element={<RoleGate role="HR_ADMIN"/>}><Route index element={<Navigate to="employees" replace/>}/><Route path="overview" element={<Overview/>}/><Route path="employees" element={<EmployeeDirectory/>}/><Route path="employees/new" element={<EmployeeForm/>}/><Route path="employees/:id" element={<EmployeeDetails/>}/><Route path="employees/:id/edit" element={<EmployeeForm edit/>}/><Route path="master/departments" element={<MasterPage key="departments" kind="departments"/>}/><Route path="master/positions" element={<MasterPage key="positions" kind="positions"/>}/><Route path="attendance" element={<AttendanceList hr/>}/><Route path="attendance/rules" element={<AttendanceSettings/>}/><Route path="attendance/:id" element={<AttendanceDetail hr/>}/></Route><Route path="self" element={<RoleGate role="EMPLOYEE"/>}><Route index element={<Navigate to="attendance" replace/>}/><Route path="attendance" element={<TodayPage/>}/><Route path="history" element={<AttendanceList/>}/><Route path="history/:id" element={<AttendanceDetail/>}/></Route><Route path="*" element={<RouteMessage/>}/></Route><Route path="*" element={<RouteMessage/>}/></Routes>;}
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><SessionProvider><App/></SessionProvider></BrowserRouter></StrictMode>);
