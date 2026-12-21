import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { query } from './api';
import type { Page } from './api';
import { useSession } from './session';
import { DataTable, Feedback, Field, LoadError, Loading, Modal, PageTitle, Pagination, Status, errorText, notify, useResource } from './ui';

export type Kind='departments'|'positions';
export type Master={id:string;name:string;active:boolean;departmentId:string|null;department:string|null};
export type Choice=Pick<Master,'id'|'name'>;
export const masterUrl=(kind:Kind)=>`/employees/master/${kind}`;
const titles={departments:'Departemen',positions:'Jabatan'};

export function MasterPicker({kind,label,value,onChange,departmentId,activeOnly=false,required=false,disabled=false}:{kind:Kind;label:string;value:Choice|null;onChange:(v:Choice|null)=>void;departmentId?:string;activeOnly?:boolean;required?:boolean;disabled?:boolean}) {
  const {api}=useSession();const id=useId();
  const [open,setOpen]=useState(false),[text,setText]=useState(''),[items,setItems]=useState<Master[]>([]),[total,setTotal]=useState(0),[index,setIndex]=useState(-1),[loading,setLoading]=useState(false),[err,setErr]=useState(''),[retry,setRetry]=useState(0);
  useEffect(()=>{if(!open||disabled)return;const c=new AbortController();setItems([]);setTotal(0);setLoading(true);setErr('');setIndex(-1);
    const timer=setTimeout(()=>{void api<Page<Master>>(masterUrl(kind)+query({search:text.trim(),departmentId,active:activeOnly?'true':undefined,limit:25}),{signal:c.signal}).then(r=>{if(!c.signal.aborted){setItems(r.items);setTotal(r.total);}}).catch(e=>{if(!c.signal.aborted)setErr(errorText(e));}).finally(()=>{if(!c.signal.aborted)setLoading(false);});},120);
    return ()=>{clearTimeout(timer);c.abort();};},[api,kind,text,departmentId,activeOnly,open,disabled,retry]);
  function close(){setOpen(false);setText('');setIndex(-1);} function select(x:Choice|null){onChange(x);close();}
  return <div className="field pick" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close();}}><label htmlFor={id}>{label}</label><div className="pick-input"><input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open&&index>=0?`${id}-${index}`:undefined} autoComplete="off" maxLength={100} required={required} disabled={disabled} value={open?text:value?.name??''} placeholder={value?.name??(required?'Cari dan pilih…':'Semua')} onFocus={()=>{setOpen(true);setText('');}} onClick={()=>setOpen(true)} onChange={e=>{setText(e.target.value);setOpen(true);}} onKeyDown={e=>{
    if(e.key==='Escape'){close();e.preventDefault();} if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);setIndex(i=>Math.max(0,Math.min(items.length-1,i+(e.key==='ArrowDown'?1:-1))));} if(open&&e.key==='Enter'){e.preventDefault();if(items[index])select(items[index]);} }}/><ChevronDown size={15}/></div>
    <div className="pick-pop" hidden={!open}><div id={`${id}-list`} role="listbox" aria-label={label}>{!required&&<button type="button" role="option" aria-selected={!value} onMouseDown={e=>e.preventDefault()} onClick={()=>select(null)}>Semua</button>}{items.map((r,i)=><button type="button" key={r.id} role="option" id={`${id}-${i}`} aria-selected={value?.id===r.id} className={i===index?'pointed':''} onMouseDown={e=>e.preventDefault()} onClick={()=>select(r)}>{r.name}{kind==='positions'&&!departmentId&&<small>{r.department}</small>}</button>)}</div>
    {loading?<small role="status">Memuat…</small>:err?<button type="button" onClick={()=>setRetry(i=>i+1)}>Coba lagi · {err}</button>:!items.length?<small>Tidak ada pilihan yang cocok.</small>:total>items.length?<small>Ketik nama untuk mempersempit {total} pilihan.</small>:null}</div>
  </div>;
}

export function MasterPage({kind}:{kind:Kind}) {
  const {api}=useSession();const [params,setParams]=useSearchParams();const {data,error,reload}=useResource<Page<Master>>(masterUrl(kind)+'?'+params);
  const [form,setForm]=useState<Master|'new'|null>(null),[confirm,setConfirm]=useState<Master|null>(null),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
  const title=titles[kind];const [parent,setParent]=useState<Choice|null>(null);
  const begin=(row:Master|'new')=>{setProblem('');setForm(row);setParent(row!=='new'&&row.departmentId?{id:row.departmentId,name:row.department!}:null);};
  async function save(row:Master|'new',name:string,active:boolean,dep?:string){if(busy)return;setBusy(true);setProblem('');
    try {await api(masterUrl(kind)+(row==='new'?'':`/${row.id}`),{method:row==='new'?'POST':'PATCH',body:{name,active,...(kind==='positions'?{departmentId:dep}:{})}});setForm(null);setConfirm(null);notify(`${title} berhasil disimpan.`);reload();}
    catch(e){setProblem(errorText(e));}finally{setBusy(false);}}
  function filter(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget),p=new URLSearchParams();for(const [k,v]of f)if(String(v).trim())p.set(k,String(v).trim());setParams(p);}
  return <><PageTitle title={title} description={kind==='positions'?'Kelola jabatan yang tersedia di setiap departemen.':'Kelola departemen yang digunakan pada profil karyawan.'} action={<button className="button primary" onClick={()=>begin('new')}><Plus size={16}/>Tambah {title.toLowerCase()}</button>}/>
    <section className="panel"><form className="toolbar" key={params.toString()} onSubmit={filter}><Field label={`Cari ${title.toLowerCase()}`}><input type="search" name="search" maxLength={100} defaultValue={params.get('search')??''} placeholder="Cari berdasarkan nama"/></Field><Field label="Status"><select name="active" defaultValue={params.get('active')??''}><option value="">Semua status</option><option value="true">Aktif</option><option value="false">Nonaktif</option></select></Field><button className="button secondary">Terapkan</button><button className="button quiet" type="reset" onClick={()=>setParams({})}>Reset</button></form>
    {error?<LoadError message={error} retry={reload}/>:!data?<Loading/>:<><DataTable rows={data.items} empty={`Tidak ada ${title.toLowerCase()} untuk ditampilkan.`} columns={[{label:title,render:r=><strong>{r.name}</strong>},...(kind==='positions'?[{label:'Departemen',render:(r:Master)=>r.department}]:[]),{label:'Status',render:r=><Status value={r.active?'ACTIVE':'INACTIVE'}/>},{label:'Aksi',render:r=><div className="actions"><button className="button compact secondary" onClick={()=>begin(r)}>Edit</button><button className="button compact quiet" onClick={()=>{setProblem('');setConfirm(r);}}>{r.active?'Nonaktifkan':'Aktifkan'}</button></div>}]} /><Pagination data={data} onPage={p=>setParams({...Object.fromEntries(params),page:String(p)})}/></> }</section>
    {form&&<Modal locked={busy} title={`${form==='new'?'Tambah':'Edit'} ${title.toLowerCase()}`} onClose={()=>setForm(null)}><form onSubmit={e=>{e.preventDefault();if(kind==='positions'&&!parent){setProblem('Pilih departemen terlebih dahulu.');return;}void save(form,String(new FormData(e.currentTarget).get('name')).trim(),form==='new'||form.active,parent?.id);}}>{problem&&<Feedback>{problem}</Feedback>}<Field label={`Nama ${title.toLowerCase()}`}><input name="name" required maxLength={100} defaultValue={form==='new'?'':form.name}/></Field>{kind==='positions'&&<MasterPicker kind="departments" label="Departemen" value={parent} onChange={setParent} activeOnly required disabled={form!=='new'}/>}
    <div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>setForm(null)}>Batal</button><button className="button primary" disabled={busy}>Simpan</button></div></form></Modal>}
    {confirm&&<Modal locked={busy} title={`${confirm.active?'Nonaktifkan':'Aktifkan'} ${title.toLowerCase()}?`} onClose={()=>setConfirm(null)}><p><strong>{confirm.name}</strong> {confirm.active?'tidak akan tersedia untuk penempatan baru. Referensi yang sudah digunakan tetap tersimpan.':'akan tersedia untuk penempatan baru jika departemennya aktif.'}</p>{problem&&<Feedback>{problem}</Feedback>}<div className="form-actions"><button autoFocus className="button secondary" disabled={busy} onClick={()=>setConfirm(null)}>Batal</button><button className="button primary" disabled={busy} onClick={()=>void save(confirm,confirm.name,!confirm.active,confirm.departmentId??undefined)}>Konfirmasi</button></div></Modal>}
  </>;
}
