const J=(d,s=200,h={})=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json',...h}});
const hash=async t=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('pg:'+t)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const DEF={name:'PickleGo Court',tagline:'Stand. Fight. Overcome.',about:'',contact:'',terms:'',payment:'',open:'6',close:'23',peakStart:'17',offRate:'300',peakRate:'350',court1:'Court 1',court2:'Court 2',amenities:'parking,cafe,rental,coaching',mapq:''};
// LOCKED: only editable here in the code (GitHub). The admin page cannot change these.
const LOCK={owner:'MARIA SALVE G. MORENO',company:'PickleGo Court',tin:'',logo:'/logo.png',cover:'/cover.jpg',footer:'© 2026 PickleGo Court. Website by Queen of Art | Developer: Almira Bagro | Contact#09774673966'};
const settings=async db=>{const r=await db.prepare('select k,v from settings').all();const s={...DEF};r.results.forEach(x=>s[x.k]=x.v);return {...s,...LOCK}};
export async function onRequest({request,env}){
 const u=new URL(request.url),p=u.pathname.replace(/^\/api\//,''),m=request.method,db=env.DB;
 try{
  if(p==='settings'&&m==='GET')return J(await settings(db));
  if(p==='follow'&&m==='GET')return J({count:(await db.prepare('select count(*) n from follows').first()).n});
  if(p==='follow'&&m==='POST'){
   const b=await request.json(),k=String(b.id||'').slice(0,64);if(k.length<8)return J({error:'Invalid'},400);
   if(b.on){const ip=request.headers.get('cf-connecting-ip')||'';
    if((await db.prepare('select count(*) n from follows where ip=?').bind(ip).first()).n>=5)return J({error:'Too many follows from this network.'},429);
    await db.prepare('insert or ignore into follows(k,ip) values(?,?)').bind(k,ip).run()}
   else await db.prepare('delete from follows where k=?').bind(k).run();
   return J({ok:true});
  }
  if(p==='promos'&&m==='GET'){try{return J((await db.prepare('select court,date_from,date_to,h_from,h_to,rate,name from promos where active=1 and date_to>=?').bind(new Date().toISOString().slice(0,10)).all()).results)}catch(e){return J([])}}
  if(p==='bookings'&&m==='GET')return J((await db.prepare("select court,hour from bookings where date=? and status not in ('cancelled','trash')").bind(u.searchParams.get('date')||'').all()).results);
  if(p==='book'&&m==='POST'){
   const b=await request.json(),s=await settings(db);
   const sl=(Array.isArray(b.slots)?b.slots:[{court:b.court,hour:b.hour}]).map(x=>({c:+(x.c??x.court),h:+(x.h??x.hour)}));
   if(!/^\d{4}-\d\d-\d\d$/.test(b.date)||!b.name||!b.phone||!sl.length||sl.length>8||sl.some(x=>![1,2].includes(x.c)||!(x.h>=+s.open&&x.h<+s.close)))return J({error:'Invalid booking'},400);
   const ph=String(b.phone).slice(0,30);
   if((await db.prepare("select count(*) n from bookings where phone=? and status='pending'").bind(ph).first()).n+sl.length>12)return J({error:'Too many unpaid bookings. Please wait for the venue to confirm your payment.'},429);
   let pm=[];try{pm=(await db.prepare('select court,date_from,date_to,h_from,h_to,rate from promos where active=1').all()).results}catch(e){}
   const pr=(c,h)=>{const r=pm.filter(x=>(!x.court||x.court==c)&&b.date>=x.date_from&&b.date<=x.date_to&&h>=x.h_from&&h<x.h_to).map(x=>x.rate);return r.length?Math.min(...r):(h>=+s.peakStart?+s.peakRate:+s.offRate)};
   let res;
   try{res=await db.batch(sl.map(x=>db.prepare('insert into bookings(court,date,hour,name,phone,ref,price) values(?,?,?,?,?,?,?)').bind(x.c,b.date,x.h,String(b.name).slice(0,80),ph,String(b.ref||'').slice(0,60),pr(x.c,x.h))))}
   catch(e){return J({error:'Sorry, one of those slots was just taken. Please pick again.'},409)}
   const ids=res.map(r=>r.meta.last_row_id),g=ids[0];
   if(ids.length>1)await db.prepare('update bookings set grp=? where id in ('+ids.map(()=>'?').join(',')+')').bind(g,...ids).run();
   return J({ok:true,price:sl.reduce((t,x)=>t+pr(x.c,x.h),0),code:'PG-'+(1000+g)});
  }
  if(p==='mybooking'&&m==='GET'){
   const g=parseInt((u.searchParams.get('code')||'').replace(/\D/g,''))-1000,ph=(u.searchParams.get('phone')||'').replace(/\D/g,'').slice(-10);
   const rs=g>0&&ph.length>=7?(await db.prepare("select court,date,hour,status,phone,name,ref,price,created from bookings where (id=? or grp=?) and status!='trash' order by hour,court").bind(g,g).all()).results:[];
   if(!rs.length||rs[0].phone.replace(/\D/g,'').slice(-10)!==ph)return J({error:'No booking found. Check your booking code and phone number.'},404);
   const ok=rs.every(r=>r.status==='confirmed'),cr=rs.map(r=>r.created).sort()[0]||'';
   return J({items:rs.map(r=>({court:r.court,date:r.date,hour:r.hour,price:r.price})),status:rs[0].status,receipt:ok?{no:'R-'+String(g).padStart(6,'0'),code:'PG-'+(1000+g),name:rs[0].name,ref:rs[0].ref,total:rs.reduce((t,r)=>t+r.price,0),booked:cr.replace(' ','T')+'Z'}:null});
  }
  if(p==='logout'&&m==='POST')return J({ok:true},200,{'set-cookie':'adm=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});
  if(p==='login'&&m==='POST'){
   const b=await request.json();
   if(!env.ADMIN_PASSWORD||b.password!==env.ADMIN_PASSWORD)return J({error:'Wrong password'},401);
   return J({ok:true},200,{'set-cookie':'adm='+await hash(env.ADMIN_PASSWORD)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800'});
  }
  if(!env.ADMIN_PASSWORD||!(request.headers.get('cookie')||'').includes('adm='+await hash(env.ADMIN_PASSWORD)))return J({error:'Unauthorized'},401);
  if(p==='admin/ping')return J({ok:true});
  if(p==='admin/bookings'&&m==='GET'){
   const q=u.searchParams,st=q.get('status')||'all',cr=+q.get('court')||0,pg=Math.max(0,+q.get('page')||0),qs=(q.get('q')||'').trim().slice(0,40),f=q.get('from')||'',t=q.get('to')||'',re=/^\d{4}-\d\d-\d\d$/;
   const w=[],a=[];
   if(st==='all')w.push("status!='trash'");else{w.push('status=?');a.push(st)}
   if(cr){w.push('court=?');a.push(cr)}
   if(re.test(f)){w.push('date>=?');a.push(f)}
   if(re.test(t)){w.push('date<=?');a.push(t)}
   if(qs){const isc=/^pg-?\d+$/i.test(qs),l='%'+qs+'%';w.push('(name like ? or phone like ? or ref like ?'+(isc?' or coalesce(grp,id)=?':'')+')');a.push(l,l,l);if(isc)a.push(parseInt(qs.replace(/\D/g,''))-1000)}
   const W=w.join(' and ');
   const rows=(await db.prepare("select coalesce(grp,id) g,min(date) date,group_concat(court||'|'||hour,';') slots,name,phone,ref,sum(price) price,status from bookings where "+W+" group by g order by min(date) desc,min(hour) desc limit 25 offset ?").bind(...a,pg*25).all()).results;
   const kpi=await db.prepare("select count(distinct coalesce(grp,id)) bk,coalesce(sum(case when status in ('pending','confirmed') then price end),0) rev,coalesce(sum(case when status='confirmed' then price end),0) col,coalesce(sum(case when status='pending' then price end),0) outs from bookings where "+W).bind(...a).first();
   return J({rows,kpi});
  }
  if(p==='admin/dashboard'&&m==='GET'){
   const re=/^\d{4}-\d\d-\d\d$/,t=u.searchParams.get('today')||'',hr=+u.searchParams.get('h')||0;
   if(!re.test(t))return J({error:'Bad date'},400);
   const D=x=>new Date(x+'T00:00:00Z'),add=(x,n)=>{const d=D(x);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
   const y=add(t,-1),d6=add(t,-6),ws=add(t,-((D(t).getUTCDay()+6)%7)),we=add(ws,6),mp=t.slice(0,7),st=await settings(db),act="status in ('pending','confirmed')";
   const [days,wk,courts,pend,cust,comp]=await Promise.all([
    db.prepare("select date,status,count(*) slots,count(distinct coalesce(grp,id)) bk,sum(price) rev from bookings where date between ? and ? and "+act+" group by date,status").bind(d6,t).all(),
    db.prepare("select coalesce(sum(price),0) rev from bookings where status='confirmed' and date between ? and ?").bind(ws,we).first(),
    db.prepare("select court,count(*) slots,count(distinct coalesce(grp,id)) bk,coalesce(sum(case when status='confirmed' then price end),0) rev from bookings where date between ? and ? and "+act+" group by court").bind(ws,we).all(),
    db.prepare("select count(distinct coalesce(grp,id)) n,coalesce(sum(price),0) amt from bookings where status='pending'").first(),
    db.prepare("select count(distinct phone) n from bookings where "+act+" and substr(date,1,7)=?").bind(mp).first(),
    db.prepare("select count(*) n from bookings where status='confirmed' and substr(date,1,7)=? and (date<? or (date=? and hour<?))").bind(mp,t,t,hr).first()]);
   return J({days:days.results,week:wk.rev,courts:courts.results,pending:pend,customers:cust.n,completed:comp.n,y,d6,open:+st.open,close:+st.close});
  }
  if(p==='admin/today'&&m==='GET'){
   const d=u.searchParams.get('date')||'';if(!/^\d{4}-\d\d-\d\d$/.test(d))return J({error:'Bad date'},400);
   return J((await db.prepare("select coalesce(grp,id) g,court,hour,name,phone,status,price from bookings where date=? and status in ('pending','confirmed') order by hour,court").bind(d).all()).results);
  }
  if(p==='admin/promos'&&m==='GET')return J((await db.prepare('select * from promos order by id desc').all()).results);
  if(p==='admin/promo'&&m==='POST'){
   const b=await request.json(),re=/^\d{4}-\d\d-\d\d$/,rate=+b.rate,hf=+b.h_from,ht=+b.h_to,c=+b.court;
   if(!String(b.name||'').trim()||![0,1,2].includes(c)||!re.test(b.date_from)||!re.test(b.date_to)||b.date_from>b.date_to||!(hf>=0&&ht<=24&&ht>hf)||!(rate>=0)||b.rate==='')return J({error:'Please fill in every promo field correctly.'},400);
   await db.prepare('insert into promos(name,court,date_from,date_to,h_from,h_to,rate) values(?,?,?,?,?,?,?)').bind(String(b.name).slice(0,60),c,b.date_from,b.date_to,hf,ht,Math.round(rate)).run();return J({ok:true});
  }
  if(p==='admin/promo-set'&&m==='POST'){
   const b=await request.json();
   if(b.del)await db.prepare('delete from promos where id=?').bind(b.id).run();else await db.prepare('update promos set active=? where id=?').bind(b.active?1:0,b.id).run();
   return J({ok:true});
  }
  if(p==='admin/export'&&m==='GET'){
   const rs=(await db.prepare("select * from bookings where status!='trash' order by date,hour").all()).results;
   const q=v=>{v=String(v??'');if(/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};
   const csv='\ufeff'+['Code,Date,Time,Court,Name,Phone,Reference,Price,Status,Booked at'].concat(rs.map(b=>['PG-'+(1000+(b.grp||b.id)),b.date,b.hour+':00','Court '+b.court,b.name,b.phone,b.ref,b.price,b.status,b.created].map(q).join(','))).join('\r\n');
   return new Response(csv,{headers:{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="picklego-bookings.csv"'}});
  }
  if(p==='admin/delete'&&m==='POST'){
   const b=await request.json();await db.prepare("delete from bookings where coalesce(grp,id)=? and status='trash'").bind(b.id).run();return J({ok:true});
  }
  if(p==='admin/booking'&&m==='POST'){
   const b=await request.json();
   if(!['pending','confirmed','cancelled','trash'].includes(b.status))return J({error:'Bad status'},400);
   try{await db.prepare('update bookings set status=? where coalesce(grp,id)=?').bind(b.status,b.id).run()}catch(e){return J({error:'That time slot is already booked by someone else.'},409)}
   return J({ok:true});
  }
  if(p==='admin/settings'&&m==='POST'){
   const b=await request.json();
   await db.batch(Object.keys(DEF).filter(k=>k in b).map(k=>db.prepare('insert into settings(k,v) values(?,?) on conflict(k) do update set v=excluded.v').bind(k,String(b[k]))));
   return J({ok:true});
  }
  return J({error:'Not found'},404);
 }catch(e){return J({error:'Server error'},500)}
}
