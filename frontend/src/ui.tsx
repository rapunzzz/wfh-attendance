import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, CircleAlert, Inbox, LoaderCircle } from 'lucide-react';
import type { Page } from './api';
import { useSession } from './session';
import { useLocation } from 'react-router-dom';

export const errorText = (error: unknown) => error instanceof Error ? error.message : 'Terjadi kesalahan. Coba lagi.';

export function useResource<T>(path: string) {
  const { api } = useSession();
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  const [result, setResult] = useState<{ path: string; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    void api<T>(path, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResult({ path, revision, data });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ path, revision, error: errorText(error) });
    });
    return () => controller.abort();
  }, [api, path, revision]);
  const current = result?.path === path && result.revision === revision ? result : undefined;
  return { data: current?.data, error: current?.error, reload };
}

export function Feedback({ children, kind = 'error' }: { children: ReactNode; kind?: 'error' | 'success' | 'info' }) {
  return <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}><CircleAlert size={17} /> <span>{children}</span></div>;
}

export function Loading() {
  return <div className="loading-state" role="status"><span><LoaderCircle className="spin" size={16} /> Memuat data…</span><i aria-hidden="true"/><i aria-hidden="true"/></div>;
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="load-error"><Feedback>{message}</Feedback><button className="button secondary" onClick={retry}>Coba lagi</button></div>;
}

const labels: Record<string, string> = {
  NOT_CHECKED_IN: 'Belum check-in', CHECKED_IN: 'Sudah check-in', COMPLETED: 'Selesai', INCOMPLETE: 'Tidak lengkap',
  ACTIVE: 'Aktif', INACTIVE: 'Nonaktif', PENDING: 'Menunggu aktivasi',
};

export function Status({ value }: { value: string }) {
  const tone = ['ACTIVE', 'COMPLETED'].includes(value) ? 'green' : ['PENDING', 'INCOMPLETE'].includes(value) ? 'amber' : value === 'CHECKED_IN' ? 'blue' : 'gray';
  return <span className={`badge ${tone}`}><span />{labels[value] ?? value}</span>;
}

export function PageTitle({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  const ref=useRef<HTMLHeadingElement>(null); const {pathname}=useLocation();
  useEffect(()=>{document.title=`${title} · WFH Attendance`;},[title]);
  useEffect(()=>{ref.current?.focus({preventScroll:true});window.scrollTo(0,0);},[pathname]);
  return <header className="page-title"><div><h1 tabIndex={-1} ref={ref}>{title}</h1>{description && <p className="muted">{description}</p>}</div>{action}</header>;
}

type Column<T> = { label: string; render: (row: T) => ReactNode };
export function DataTable<T extends { id: string }>({ rows, columns, empty }: { rows: T[]; columns: Column<T>[]; empty: string }) {
  if (!rows.length) return <div className="empty"><Inbox size={25} />{empty}</div>;
  return <div className="table-scroll"><table><thead><tr>{columns.map(({ label }) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}>{columns.map(({ label, render }) => <td key={label}><span className="cell-label" aria-hidden="true">{label}</span><div>{render(row)}</div></td>)}</tr>)}</tbody></table></div>;
}

export function Pagination({ data, onPage }: { data: Pick<Page<unknown>, 'page' | 'limit' | 'total'>; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.min(100_000, Math.ceil(data.total / data.limit)));
  return <div className="pagination"><small>{data.total ? `${Math.min(data.total,(data.page-1)*data.limit+1)}–${Math.min(data.total,data.page*data.limit)} dari ${data.total} hasil` : '0 hasil'}</small><div><small>Halaman {data.page} / {pages}</small>
    <button title="Halaman sebelumnya" aria-label="Halaman sebelumnya" className="icon-button" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}><ChevronLeft size={18} /></button>
    <button title="Halaman berikutnya" aria-label="Halaman berikutnya" className="icon-button" disabled={data.page >= pages} onClick={() => onPage(data.page + 1)}><ChevronRight size={18} /></button>
  </div></div>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Modal({title,children,onClose,locked=false}:{title:string;children:ReactNode;onClose:()=>void;locked?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null),heading=useId();
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return ()=>dialog?.close();},[]);
  return <dialog ref={ref} aria-labelledby={heading} onCancel={e=>{e.preventDefault();if(!locked)onClose();}}><h2 id={heading}>{title}</h2>{children}</dialog>;
}
export function notify(text:string){ window.dispatchEvent(new CustomEvent('wfh-notice',{detail:text})); }
