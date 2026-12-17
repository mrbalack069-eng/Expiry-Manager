import React, { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from './supabase';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { toGregorian, toJalaali, jalaaliMonthLength } from 'jalaali-js';
import {
  Activity, AlertCircle, AlertTriangle, Barcode, Bell, CalendarDays, Check,
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock3, LayoutDashboard,
  LogOut, Menu, Package, Plus, Search, ShieldCheck, SlidersHorizontal, Users,
  X, Boxes, Trash2, Edit3, ScanLine, RefreshCw, History, Eye
} from 'lucide-react';

const today = new Date();
const isoToday = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
const months = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const isoFromJ = (jy,jm,jd) => { const g=toGregorian(jy,jm,jd); return `${g.gy}-${String(g.gm).padStart(2,'0')}-${String(g.gd).padStart(2,'0')}`; };
const faDate = value => { if(!value)return '—'; const [y,m,d]=value.slice(0,10).split('-').map(Number); const j=toJalaali(y,m,d); return `${j.jy}/${String(j.jm).padStart(2,'0')}/${String(j.jd).padStart(2,'0')}`; };
const daysLeft = value => Math.ceil((new Date(value+'T23:59:59').getTime()-new Date(isoToday+'T00:00:00').getTime())/86400000);
const statusOf = value => { const n=daysLeft(value); return n<0?'expired':n===0?'today':n<=7?'urgent':n<=30?'soon':'safe'; };
const statusLabel = {expired:'منقضی‌شده',today:'امروز',urgent:'تا ۷ روز',soon:'تا ۳۰ روز',safe:'معتبر'};
const faNum = n => Number(n||0).toLocaleString('fa-IR');
const emptyForm = () => ({barcode:'',name:'',brand:'',category:'',weight_volume:'',quantity:'',expiry_date:''});

function JalaliPicker({value,onChange}) {
  const initial = value ? toJalaali(...value.slice(0,10).split('-').map(Number)) : toJalaali(new Date());
  const [jy,setJy]=useState(initial.jy), [jm,setJm]=useState(initial.jm), [open,setOpen]=useState(false);
  useEffect(()=>{ if(value){const j=toJalaali(...value.slice(0,10).split('-').map(Number));setJy(j.jy);setJm(j.jm);} },[value]);
  const firstDow = (new Date(isoFromJ(jy,jm,1)+'T12:00:00').getDay()+1)%7;
  const count = jalaaliMonthLength(jy,jm);
  const cells = [...Array(firstDow).fill(null),...Array.from({length:count},(_,i)=>i+1)];
  const prev=()=>{if(jm===1){setJm(12);setJy(jy-1)}else setJm(jm-1)};
  const next=()=>{if(jm===12){setJm(1);setJy(jy+1)}else setJm(jm+1)};
  const selected = value ? toJalaali(...value.slice(0,10).split('-').map(Number)) : null;
  const choose=d=>{onChange(isoFromJ(jy,jm,d));setOpen(false)};
  return <div className="jalali-wrap">
    <button type="button" className="date-input" onClick={()=>setOpen(!open)}><CalendarDays size={17}/><span>{value?faDate(value):'انتخاب تاریخ شمسی'}</span><ChevronDown size={16}/></button>
    {open&&<div className="calendar-pop">
      <div className="calendar-head"><button type="button" onClick={prev}><ChevronRight/></button><b>{months[jm-1]} {faNum(jy)}</b><button type="button" onClick={next}><ChevronLeft/></button></div>
      <div className="calendar-grid weekdays">{['ش','ی','د','س','چ','پ','ج'].map(x=><span key={x}>{x}</span>)}</div>
      <div className="calendar-grid">{cells.map((d,i)=>d?<button type="button" key={i} className={selected&&selected.jy===jy&&selected.jm===jm&&selected.jd===d?'selected':''} onClick={()=>choose(d)}>{faNum(d)}</button>:<i key={i}/>)}</div>
      <button type="button" className="today-btn" onClick={()=>{onChange(isoToday);setOpen(false)}}>رفتن به امروز</button>
    </div>}
  </div>;
}

export default function App(){
  const [session,setSession]=useState(null), [profile,setProfile]=useState(null);
  const [batches,setBatches]=useState([]), [loading,setLoading]=useState(false);
  const [page,setPage]=useState('dashboard'), [query,setQuery]=useState(''), [filter,setFilter]=useState('all');
  const [modal,setModal]=useState(false), [editing,setEditing]=useState(null), [form,setForm]=useState(emptyForm());
  const [auth,setAuth]=useState({email:'',password:''}), [notice,setNotice]=useState('');
  const [scanOpen,setScanOpen]=useState(false), [mobileNav,setMobileNav]=useState(false);
  const [users,setUsers]=useState([]), [logs,setLogs]=useState([]);
  const [productFound,setProductFound]=useState(false), [barcodeBusy,setBarcodeBusy]=useState(false);
  const videoRef=useRef(null), scannerRef=useRef(null), lastLookup=useRef('');
  const role=profile?.role||'seller', isManager=role==='manager';

  useEffect(()=>{ if(!isSupabaseConfigured)return; supabase.auth.getSession().then(({data})=>setSession(data.session)); const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>setSession(s)); return ()=>subscription.unsubscribe(); },[]);
  useEffect(()=>{ if(session) refreshAll(); else {setProfile(null);setBatches([]);} },[session]);
  async function refreshAll(){
    setLoading(true);
    const {data:p,error:pe}=await supabase.from('profiles').select('id,username,full_name,role').eq('id',session.user.id).single();
    if(pe||!p){setNotice('پروفایل این حساب در جدول profiles پیدا نشد. ساختار پروفایل را بررسی کنید.');setLoading(false);return;}
    setProfile(p);
    const {data,error}=await supabase.from('expiry_batches').select('id,product_id,batch_code,expiry_date,quantity,notes,created_by,created_at,products(id,name,brand,barcode,category,weight_volume,unit)').order('expiry_date');
    if(error){setNotice('خطا در دریافت کالاها: '+error.message);setLoading(false);return;}
    setBatches((data||[]).map(b=>({...b,product:b.products||{}})));
    if(p.role==='manager'){
      const [u,l]=await Promise.all([
        supabase.from('profiles').select('id,username,full_name,role').order('username'),
        supabase.from('audit_logs').select('id,actor_id,action,entity_type,entity_id,details,created_at').order('created_at',{ascending:false}).limit(150)
      ]);
      if(!u.error)setUsers(u.data||[]);
      if(!l.error)setLogs(l.data||[]);
    }
    setLoading(false);
  }
  async function signIn(e){e.preventDefault();setNotice('');if(!isSupabaseConfigured){setNotice('ابتدا آدرس و کلید Supabase را در تنظیمات محیطی وارد کنید.');return;}const {error}=await supabase.auth.signInWithPassword({email:auth.email.trim(),password:auth.password});if(error)setNotice('ورود انجام نشد؛ ایمیل و رمز حساب Supabase را بررسی کنید.');}
  async function logout(){await supabase.auth.signOut();setSession(null);setProfile(null);}
  const stats=useMemo(()=>({total:batches.length,expired:batches.filter(x=>statusOf(x.expiry_date)==='expired').length,today:batches.filter(x=>statusOf(x.expiry_date)==='today').length,urgent:batches.filter(x=>statusOf(x.expiry_date)==='urgent').length,soon:batches.filter(x=>statusOf(x.expiry_date)==='soon').length,safe:batches.filter(x=>statusOf(x.expiry_date)==='safe').length}),[batches]);
  const visible=useMemo(()=>batches.filter(b=>{const s=statusOf(b.expiry_date),q=query.trim().toLowerCase(),p=b.product||{};return(filter==='all'||s===filter)&&(!q||[p.name,p.brand,p.barcode,p.category].some(v=>(v||'').toLowerCase().includes(q)));}),[batches,filter,query]);
  function openNew(){setEditing(null);setForm(emptyForm());setProductFound(false);setModal(true);}
  function openEdit(b){setEditing(b);const p=b.product||{};setForm({barcode:p.barcode||'',name:p.name||'',brand:p.brand||'',category:p.category||'',weight_volume:p.weight_volume||p.unit||'',quantity:String(b.quantity||''),expiry_date:b.expiry_date||''});setProductFound(true);setModal(true);}
  async function lookupBarcode(raw){
    const code=(raw||'').trim(); if(!code||code===lastLookup.current||!isSupabaseConfigured||!session)return;
    lastLookup.current=code;setBarcodeBusy(true);
    const {data,error}=await supabase.from('products').select('id,name,brand,barcode,category,weight_volume').eq('barcode',code).maybeSingle();
    setBarcodeBusy(false);
    if(error){setNotice('جست‌وجوی بارکد ناموفق بود: '+error.message);return;}
    if(data){setProductFound(true);setForm(f=>({...f,name:data.name||'',brand:data.brand||'',category:data.category||'',weight_volume:data.weight_volume||''}));setNotice('محصول قبلاً ثبت شده؛ اطلاعاتش بارگذاری شد. می‌توانی ویرایش کنی.');}
    else{setProductFound(false);setForm(f=>({...f,name:'',brand:'',category:'',weight_volume:''}));setNotice('این بارکد در بانک اطلاعاتی خودت نیست؛ مشخصات محصول را یک‌بار وارد کن.');}
  }
  function changeBarcode(code){setForm(f=>({...f,barcode:code}));lastLookup.current='';}
  async function saveBatch(e){
    e.preventDefault();
    if(!form.barcode.trim()||!form.name.trim()||!form.quantity||Number(form.quantity)<1||!form.expiry_date){setNotice('بارکد، نام محصول، تعداد معتبر و تاریخ انقضا الزامی است.');return;}
    if(!isSupabaseConfigured||!session){setNotice('برای ذخیره مشترک، اتصال Supabase و ورود لازم است.');return;}
    const productData={barcode:form.barcode.trim(),name:form.name.trim(),brand:form.brand.trim(),category:form.category.trim(),weight_volume:form.weight_volume.trim()};
    let productId=editing?.product_id||null;
    if(productId){
      const {error}=await supabase.from('products').update(productData).eq('id',productId);
      if(error){setNotice('ذخیره مشخصات محصول ناموفق بود: '+error.message);return;}
    }else{
      const {data:found,error:fe}=await supabase.from('products').select('id').eq('barcode',productData.barcode).maybeSingle();
      if(fe){setNotice('خطا در بررسی بارکد: '+fe.message);return;}
      if(found){productId=found.id;const {error}=await supabase.from('products').update(productData).eq('id',productId);if(error){setNotice(error.message);return;}}
      else {const {data:created,error}=await supabase.from('products').insert(productData).select('id').single();if(error){setNotice('ثبت محصول ناموفق بود: '+error.message);return;}productId=created.id;}
    }
    const batchData={product_id:productId,quantity:Number(form.quantity),expiry_date:form.expiry_date,created_by:session.user.id};
    let result;
    if(editing) result=await supabase.from('expiry_batches').update({quantity:batchData.quantity,expiry_date:batchData.expiry_date}).eq('id',editing.id);
    else result=await supabase.from('expiry_batches').insert(batchData);
    if(result.error){setNotice('ثبت سری ناموفق بود: '+result.error.message);return;}
    setModal(false);lastLookup.current='';setNotice('اطلاعات با موفقیت ذخیره شد.');await refreshAll();
  }
  async function removeBatch(b){if(!confirm('این سری از محصول حذف شود؟'))return;const {error}=await supabase.from('expiry_batches').delete().eq('id',b.id);if(error){setNotice('حذف انجام نشد: '+error.message);return;}setNotice('سری حذف شد.');await refreshAll();}
  async function changeRole(userId,newRole){if(!isManager||userId===session.user.id){setNotice('نمی‌توانی نقش حساب خودت را از این قسمت تغییر بدهی.');return;}const {error}=await supabase.from('profiles').update({role:newRole}).eq('id',userId);if(error){setNotice('تغییر نقش انجام نشد: '+error.message);return;}setNotice('نقش کاربر تغییر کرد.');await refreshAll();}
  function startScan(){setScanOpen(true);}
  useEffect(()=>{if(!scanOpen)return;let controls=null,cancelled=false;const reader=new BrowserMultiFormatReader();scannerRef.current=reader;const timer=setTimeout(async()=>{try{controls=await reader.decodeFromVideoDevice(undefined,videoRef.current,(result)=>{if(result&&!cancelled){const code=result.getText();changeBarcode(code);lookupBarcode(code);setScanOpen(false);}});}catch{if(!cancelled){setNotice('دسترسی دوربین ممکن نیست؛ مجوز دوربین و HTTPS را بررسی کن.');setScanOpen(false);}}},150);return()=>{cancelled=true;clearTimeout(timer);try{controls?.stop();reader.reset();}catch{}};},[scanOpen]);
  useEffect(()=>()=>{try{scannerRef.current?.reset();}catch{}},[]);
  const recent=[...batches].sort((a,b)=>a.expiry_date.localeCompare(b.expiry_date)).slice(0,6);

  if(!session){
    return <div className="auth-wrap"><div className="auth-card"><div className="brand-mark"><img src="/expiry-manager-icon.png" alt="Expiry Manager" /></div><div className="eyebrow">EXPIRY MANAGER</div><h1>ورود به حساب کاربری</h1><p>سامانه مدیریت تاریخ انقضای محصولات فروشگاه</p><form onSubmit={signIn}><label>ایمیل حساب Supabase</label><input type="email" autoComplete="username" value={auth.email} onChange={e=>setAuth({...auth,email:e.target.value})} required placeholder="ایمیل ثبت‌شده هنگام ساخت حساب"/><label>رمز عبور</label><input type="password" autoComplete="current-password" value={auth.password} onChange={e=>setAuth({...auth,password:e.target.value})} required/><button className="primary full" type="submit">ورود</button></form>{notice&&<div className="notice">{notice}</div>}<div className="auth-footnote">حساب‌ها از Supabase Authentication مدیریت می‌شوند. نقش هر کاربر از جدول profiles تعیین می‌شود.</div></div></div>;
  }
  if(!profile)return <div className="auth-wrap"><div className="auth-card"><RefreshCw className="spin"/><h2>در حال دریافت اطلاعات حساب...</h2>{notice&&<div className="notice">{notice}</div>}<button className="outline-btn" onClick={logout}>خروج</button></div></div>;

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav?'open':''}`}><div className="side-brand"><div className="brand-mark small"><img src="/expiry-manager-icon.png" alt="Expiry Manager" /></div><div><b>Expiry Manager</b><span>مدیریت تاریخ انقضا</span></div><button className="icon-btn close-nav" onClick={()=>setMobileNav(false)}><X/></button></div>
      <div className="side-label">منوی اصلی</div>
      <Nav active={page==='dashboard'} onClick={()=>{setPage('dashboard');setMobileNav(false)}} icon={<LayoutDashboard/>}>داشبورد</Nav>
      <Nav active={page==='products'} onClick={()=>{setPage('products');setMobileNav(false)}} icon={<Package/>}>محصولات و سری‌ها</Nav>
      <Nav active={page==='users'} onClick={()=>{setPage('users');setMobileNav(false)}} icon={<Users/>} hidden={!isManager}>مدیریت کاربران</Nav>
      <Nav active={page==='logs'} onClick={()=>{setPage('logs');setMobileNav(false)}} icon={<History/>} hidden={!isManager}>تاریخچه فعالیت‌ها</Nav>
      <div className="sidebar-bottom"><div className="user-mini"><div className="avatar">{(profile.full_name||profile.username||'م').slice(0,1)}</div><div><b>{profile.full_name||profile.username||'کاربر'}</b><span>{isManager?'مدیر':'فروشنده'}</span></div><button className="icon-btn" title="خروج" onClick={logout}><LogOut/></button></div><div className="version">Expiry Manager · نسخه ۲</div></div>
    </aside>
    {mobileNav&&<div className="scrim" onClick={()=>setMobileNav(false)}/>}
    <main className="main-area"><header className="topbar"><div className="top-left"><button className="icon-btn mobile-menu" onClick={()=>setMobileNav(true)}><Menu/></button><div><div className="breadcrumb">مدیریت فروشگاه <ChevronLeft size={14}/><b>{({dashboard:'داشبورد',products:'محصولات و سری‌ها',users:'مدیریت کاربران',logs:'تاریخچه فعالیت‌ها'})[page]}</b></div><div className="welcome">سامانه مدیریت تاریخ انقضای محصولات</div></div></div><div className="top-actions"><div className="date-chip"><CalendarDays size={16}/>{new Intl.DateTimeFormat('fa-IR',{dateStyle:'full'}).format(today)}</div><button className="icon-btn" onClick={()=>{setPage('products');setFilter('urgent')}}><Bell/></button><div className="top-avatar">{(profile.full_name||profile.username||'م').slice(0,1)}</div></div></header>
      <div className="content">
        {notice&&<div className="toast"><CheckCircle2 size={17}/>{notice}<button onClick={()=>setNotice('')}><X size={16}/></button></div>}
        {loading&&<div className="loading-line">در حال به‌روزرسانی اطلاعات...</div>}
        {page==='dashboard'&&<><div className="page-heading"><div><div className="eyebrow">OVERVIEW</div><h1>داشبورد مدیریتی</h1><p>نمای کلی وضعیت سری‌های کالا و تاریخ انقضای آن‌ها</p></div><button className="primary" onClick={openNew}><Plus/>ثبت سری جدید</button></div>
          <div className="stats-grid"><Stat title="کل سری‌های ثبت‌شده" value={stats.total} icon={<Boxes/>} tone="blue"/><Stat title="منقضی‌شده" value={stats.expired} icon={<AlertCircle/>} tone="red"/><Stat title="انقضا تا ۷ روز" value={stats.urgent+stats.today} icon={<AlertTriangle/>} tone="orange"/><Stat title="انقضا تا ۳۰ روز" value={stats.soon} icon={<Clock3/>} tone="yellow"/></div>
          <div className="dashboard-grid"><section className="panel expiry-panel"><PanelHead title="نیازمند رسیدگی" sub="سری‌هایی که زودتر منقضی می‌شوند" action={()=>setPage('products')}/><ProductTable products={recent} onEdit={openEdit} onDelete={isManager?removeBatch:null}/></section><section className="panel summary-panel"><PanelHead title="وضعیت کلی" sub="توزیع سری‌ها بر اساس انقضا"/><div className="donut-wrap"><div className="donut" style={{background:`conic-gradient(#d84c55 0 ${stats.total?stats.expired/stats.total*100:0}%,#e89a42 0 ${stats.total?(stats.expired+stats.today+stats.urgent)/stats.total*100:0}%,#e8bd51 0 ${stats.total?(stats.expired+stats.today+stats.urgent+stats.soon)/stats.total*100:0}%,#2f9b78 0 100%)`}}><div><b>{faNum(stats.total)}</b><span>سری کالا</span></div></div></div><div className="legend"><Legend color="#d84c55" label="منقضی‌شده" value={stats.expired}/><Legend color="#e89a42" label="امروز و تا ۷ روز" value={stats.today+stats.urgent}/><Legend color="#e8bd51" label="تا ۳۰ روز" value={stats.soon}/><Legend color="#2f9b78" label="معتبر" value={stats.safe}/></div></section></div>
          <section className="panel quick-panel"><PanelHead title="دسترسی سریع" sub="عملیات پرکاربرد سامانه"/><div className="quick-actions"><button onClick={openNew}><span className="quick-icon green"><Plus/></span><b>ثبت سری جدید</b><small>ثبت تعداد و تاریخ انقضای تازه</small><ChevronLeft/></button><button onClick={()=>setPage('products')}><span className="quick-icon blue"><Search/></span><b>جست‌وجوی محصولات</b><small>جست‌وجو با نام یا بارکد</small><ChevronLeft/></button><button onClick={()=>{setPage('products');setFilter('expired')}}><span className="quick-icon red"><AlertCircle/></span><b>کالاهای منقضی‌شده</b><small>مشاهده موارد نیازمند رسیدگی</small><ChevronLeft/></button></div></section>
        </>}
        {page==='products'&&<><div className="page-heading"><div><div className="eyebrow">INVENTORY</div><h1>محصولات و سری‌های انقضا</h1><p>هر ردیف یک سری مستقل با تعداد و تاریخ انقضای جداگانه است.</p></div><button className="primary" onClick={openNew}><Plus/>ثبت سری جدید</button></div><section className="panel product-list-panel"><div className="list-toolbar"><div className="search-box"><Search/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="جست‌وجوی نام، برند، دسته‌بندی یا بارکد..."/></div><div className="filter-wrap"><SlidersHorizontal/><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">همه وضعیت‌ها</option>{Object.entries(statusLabel).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select><ChevronDown/></div></div><ProductTable products={visible} onEdit={openEdit} onDelete={isManager?removeBatch:null}/><div className="table-footer">نمایش {faNum(visible.length)} سری از {faNum(batches.length)} سری</div></section></>}
        {page==='users'&&isManager&&<><div className="page-heading"><div><div className="eyebrow">TEAM</div><h1>مدیریت کاربران</h1><p>مشاهده کاربران و تعیین نقش مدیر یا فروشنده</p></div></div><section className="panel"><div className="panel-head"><div><h2>حساب‌های ثبت‌شده</h2><p>ساخت حساب جدید از بخش Authentication در Supabase انجام می‌شود.</p></div></div><div className="table-scroll"><table><thead><tr><th>نام کاربری</th><th>نام کامل</th><th>نقش</th><th>شناسه حساب</th></tr></thead><tbody>{users.map(u=><tr key={u.id}><td>{u.username||'—'}</td><td>{u.full_name||'—'}</td><td><select className="role-select" value={u.role} disabled={u.id===session.user.id} onChange={e=>changeRole(u.id,e.target.value)}><option value="seller">فروشنده</option><option value="manager">مدیر</option></select></td><td className="code-cell">{u.id}</td></tr>)}</tbody></table></div></section><div className="form-note wide-note"><ShieldCheck/>برای ایجاد حساب فروشنده، ابتدا کاربر را در Supabase Authentication بساز؛ سپس پروفایل او باید در جدول profiles وجود داشته باشد. نقش پیش‌فرض seller است.</div></>}
        {page==='logs'&&isManager&&<><div className="page-heading"><div><div className="eyebrow">AUDIT TRAIL</div><h1>تاریخچه فعالیت‌ها</h1><p>ثبت عملیات کاربران روی محصولات و سری‌های انقضا</p></div></div><section className="panel"><div className="table-scroll"><table><thead><tr><th>زمان</th><th>کاربر</th><th>عملیات</th><th>نوع اطلاعات</th><th>جزئیات</th></tr></thead><tbody>{logs.map(l=><tr key={l.id}><td>{new Date(l.created_at).toLocaleString('fa-IR')}</td><td>{users.find(u=>u.id===l.actor_id)?.full_name||users.find(u=>u.id===l.actor_id)?.username||l.actor_id||'کاربر'}</td><td>{({INSERT:'ثبت',UPDATE:'ویرایش',DELETE:'حذف'})[l.action]||l.action}</td><td>{l.entity_type==='products'?'مشخصات محصول':'سری انقضا'}</td><td>{JSON.stringify(l.details||{}).slice(0,180)}</td></tr>)}</tbody></table></div></section></>}
        <footer className="footer"><span>© 2026 Expiry Manager</span><span>سامانه مدیریت تاریخ انقضای محصولات</span></footer>
      </div>
    </main>
    {modal&&<div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setModal(false)}><div className="modal"><div className="modal-head"><div><span className="eyebrow">PRODUCT BATCH</span><h2>{editing?'ویرایش سری کالا':'ثبت محصول / سری جدید'}</h2><p>با اسکن بارکد، مشخصات ذخیره‌شده محصول پیدا می‌شود.</p></div><button className="icon-btn" onClick={()=>setModal(false)}><X/></button></div><form onSubmit={saveBatch} className="product-form"><div className="form-grid">
      <div className="field span-2"><label>بارکد محصول *</label><div className="barcode-input"><input value={form.barcode} onChange={e=>changeBarcode(e.target.value)} onBlur={()=>lookupBarcode(form.barcode)} placeholder="بارکد را وارد یا اسکن کن" required/><button type="button" className="scan-btn" onClick={startScan}><ScanLine/>اسکن</button></div>{barcodeBusy&&<small>در حال جست‌وجو در بانک اطلاعاتی خودت...</small>}{productFound&&<small className="success-text">محصول در بانک اطلاعاتی پیدا شد.</small>}</div>
      <div className="field span-2"><label>نام محصول *</label><input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="مثلاً شیر کم‌چرب" required/></div>
      <div className="field"><label>برند</label><input value={form.brand} onChange={e=>setForm({...form,brand:e.target.value})} placeholder="نام برند"/></div>
      <div className="field"><label>دسته‌بندی</label><input value={form.category} onChange={e=>setForm({...form,category:e.target.value})} placeholder="مثلاً لبنیات"/></div>
      <div className="field span-2"><label>وزن یا حجم</label><input value={form.weight_volume} onChange={e=>setForm({...form,weight_volume:e.target.value})} placeholder="مثلاً ۹۰۰ گرم یا ۱ لیتر"/></div>
      <div className="field"><label>تعداد این سری *</label><input type="number" min="1" value={form.quantity} onChange={e=>setForm({...form,quantity:e.target.value})} placeholder="مثلاً ۱۲" required/></div>
      <div className="field"><label>تاریخ انقضا *</label><JalaliPicker value={form.expiry_date} onChange={v=>setForm({...form,expiry_date:v})}/></div>
    </div><div className="form-note"><AlertCircle/>{productFound?'مشخصات محصول قابل ویرایش است؛ تعداد و تاریخ فقط برای این سری ذخیره می‌شوند.':'اگر بارکد جدید باشد، چهار مشخصه محصول ذخیره می‌شود؛ تعداد و تاریخ فقط برای این سری هستند.'}</div><div className="modal-actions"><button type="button" className="outline-btn" onClick={()=>setModal(false)}>انصراف</button><button type="submit" className="primary"><Check/>{editing?'ذخیره تغییرات':'ثبت اطلاعات'}</button></div></form></div></div>}
    {scanOpen&&<div className="modal-backdrop"><div className="modal scan-modal"><div className="modal-head"><div><h2>اسکن بارکد محصول</h2><p>بارکد را مقابل دوربین قرار بده.</p></div><button className="icon-btn" onClick={()=>setScanOpen(false)}><X/></button></div><video ref={videoRef} className="scanner-video"/><div className="scan-help"><Barcode/>دوربین را روی بارکد ثابت نگه دار.</div></div></div>}
  </div>;
}
function Nav({active,onClick,icon,children,hidden}){if(hidden)return null;return <button className={`nav-item ${active?'active':''}`} onClick={onClick}>{icon}{children}</button>}
function Stat({title,value,icon,tone}){return <div className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><div className="stat-copy"><span>{title}</span><b>{faNum(value)}</b></div></div>}
function PanelHead({title,sub,action}){return <div className="panel-head"><div><h2>{title}</h2><p>{sub}</p></div>{action&&<button className="link-btn" onClick={action}>مشاهده همه <ChevronLeft/></button>}</div>}
function Legend({color,label,value}){return <div className="legend-row"><i style={{background:color}}/><span>{label}</span><b>{faNum(value)}</b></div>}
function ProductTable({products,onEdit,onDelete}){return <div className="table-scroll"><table><thead><tr><th>نام محصول</th><th>برند / وزن</th><th>بارکد</th><th>تعداد</th><th>تاریخ انقضا</th><th>وضعیت</th><th>ثبت‌کننده</th><th></th></tr></thead><tbody>{products.length?products.map(b=>{const p=b.product||{},s=statusOf(b.expiry_date),n=daysLeft(b.expiry_date);return <tr key={b.id}><td><div className="product-cell"><div className="product-thumb"><Package/></div><div><b>{p.name||'بدون نام'}</b><small>{p.category||'بدون دسته‌بندی'}</small></div></div></td><td>{[p.brand,p.weight_volume||p.unit].filter(Boolean).join(' · ')||'—'}</td><td className="code-cell">{p.barcode||'—'}</td><td className="qty-cell">{faNum(b.quantity)} عدد</td><td className="date-cell">{faDate(b.expiry_date)}</td><td><span className={`status-pill ${s}`}><i/>{statusLabel[s]} {n>=0?`(${faNum(n)} روز)`:''}</span></td><td>{b.created_by||'—'}</td><td><div className="row-actions"><button title="ویرایش" onClick={()=>onEdit(b)}><Edit3/></button>{onDelete&&<button title="حذف سری" onClick={()=>onDelete(b)}><Trash2/></button>}</div></td></tr>}) : <tr><td colSpan="8"><div className="empty-state"><Package/><b>موردی پیدا نشد</b><span>هنوز سری ثبت نشده یا فیلتر نتیجه‌ای ندارد.</span></div></td></tr>}</tbody></table></div>}
