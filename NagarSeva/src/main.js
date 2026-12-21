import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY &&
  !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE'));
const supabase = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
}) : null;

const $ = id => document.getElementById(id);
const categories = ['Roads & potholes','Garbage & sanitation','Streetlights','Drainage & sewer','Water supply','Accident / road hazard','Damaged footpath','Other municipal issue'];
const statuses = ['Submitted','Under Review','In Progress','Resolved','Closed'];
let pickMap, pickMarker, overviewMap;
let session = null;
let adminComplaints = [];

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function setMessage(id, message, isError=false) {
  const el = $(id); if (!el) return;
  el.textContent = message;
  el.style.color = isError ? '#b54737' : '';
}
function showSection(id) {
  $(id)?.scrollIntoView({behavior:'smooth', block:'start'});
  document.querySelector('.nav nav')?.classList.remove('open');
}
window.showSection = showSection;

function initMaps() {
  if (!window.L) {
    document.querySelectorAll('.map,.overview-map').forEach(el => el.innerHTML = '<div class="empty">Map unavailable. Check your internet connection.</div>');
    return;
  }
  const center = [28.4744,77.5030];
  const tiles = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  const attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  pickMap = L.map('pickMap').setView(center,12);
  L.tileLayer(tiles,{maxZoom:19,attribution}).addTo(pickMap);
  pickMap.on('click',e => setPin(e.latlng.lat,e.latlng.lng));
  overviewMap = L.map('overviewMap',{scrollWheelZoom:false}).setView(center,12);
  L.tileLayer(tiles,{maxZoom:19,attribution}).addTo(overviewMap);
  L.marker(center).addTo(overviewMap).bindPopup('Greater Noida · map centre');
  setTimeout(()=>{pickMap?.invalidateSize();overviewMap?.invalidateSize();},300);
}
function setPin(lat,lng) {
  $('latitude').value=lat.toFixed(6); $('longitude').value=lng.toFixed(6);
  $('coordText').textContent=`${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  $('googleLink').href=`https://www.google.com/maps?q=${lat},${lng}`;
  if (pickMap) {
    if (pickMarker) pickMarker.setLatLng([lat,lng]);
    else pickMarker=L.marker([lat,lng]).addTo(pickMap);
    pickMap.setView([lat,lng],15);
  }
}
function resetPin() {
  if (pickMarker && pickMap) pickMap.removeLayer(pickMarker);
  pickMarker=null; $('latitude').value=''; $('longitude').value='';
  $('coordText').textContent='No map point selected'; $('googleLink').href='https://maps.google.com';
}
function useCurrentLocation() {
  if (!navigator.geolocation) return alert('Location is not supported by this browser.');
  navigator.geolocation.getCurrentPosition(p=>setPin(p.coords.latitude,p.coords.longitude),
    ()=>alert('Location permission was not granted. You can still click the map.'),
    {enableHighAccuracy:true,timeout:10000,maximumAge:60000});
}
window.useCurrentLocation=useCurrentLocation;

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return [...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');
}
function makeReference() {
  const bytes = new Uint8Array(4); crypto.getRandomValues(bytes);
  return `NGN-${new Date().getFullYear()}-${[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase()}`;
}
async function submitComplaint(event) {
  event.preventDefault();
  if (!supabase) return setMessage('formMessage','Website setup is incomplete. Add Supabase environment variables and redeploy.',true);
  const form=event.currentTarget;
  const file=$('photo').files?.[0];
  if (file && (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>1500000))
    return setMessage('formMessage','Photo must be JPG, PNG or WEBP and smaller than 1.5 MB.',true);
  const token=randomToken(), id=crypto.randomUUID(), reference=makeReference();
  let photoPath=null;
  try {
    if (file) {
    photoPath = `incoming/${crypto.randomUUID()}.${file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'}`;
      const {error:uploadError}=await supabase.storage.from('complaint-evidence').upload(photoPath,file,{contentType:file.type,upsert:false});
      if (uploadError) throw uploadError;
    }
    const payload={
      id, reference_id:reference, tracking_token:token,
      category:$('category').value, title:$('title').value.trim(),
      description:$('description').value.trim(), urgency:$('urgency').value,
      locality:$('locality').value.trim(), landmark:$('landmark').value.trim(),
      citizen_name:$('citizenName').value.trim()||null, contact:$('contact').value.trim()||null,
      latitude:$('latitude').value?Number($('latitude').value):null,
      longitude:$('longitude').value?Number($('longitude').value):null,
      photo_path:photoPath
    };
    const {data,error}=await supabase.rpc('submit_complaint',{p_payload:payload});
    if (error) throw error;
    $('formMessage').replaceChildren();
    const msg=document.createElement('p');
    msg.textContent='Complaint submitted successfully. Save both credentials; the tracking code is shown only once.';
    const ref=document.createElement('p'); ref.innerHTML=`<b>Reference ID: ${escapeHtml(data.reference_id)}</b>`;
    const secret=document.createElement('p'); secret.innerHTML=`<b>Private tracking code: ${escapeHtml(token)}</b>`;
    const copy=document.createElement('button'); copy.className='btn light small'; copy.type='button'; copy.textContent='Copy reference and code';
    copy.addEventListener('click',()=>navigator.clipboard?.writeText(`Reference: ${data.reference_id}\nTracking code: ${token}`));
    $('formMessage').append(msg,ref,secret,copy);
    $('trackId').value=data.reference_id; $('trackToken').value=token;
    form.reset(); resetPin();
  } catch (error) {
    console.error(error);
    setMessage('formMessage',error.message||'Could not submit complaint. Please try again.',true);
  }
}
async function trackComplaint() {
  if (!supabase) return setMessage('trackResult','Portal setup is incomplete.',true);
  const reference=$('trackId').value.trim().toUpperCase(), token=$('trackToken').value.trim();
  if (!reference || !token) return setMessage('trackResult','Enter both your reference ID and private tracking code.',true);
  const {data,error}=await supabase.rpc('track_complaint',{p_reference_id:reference,p_tracking_token:token});
  if (error || !data) return setMessage('trackResult','No matching complaint was found. Check both credentials.',true);
  const history=(data.history||[]).map(h=>`<div><b>${escapeHtml(h.status)}</b><small>${escapeHtml(new Date(h.created_at).toLocaleString())} — ${escapeHtml(h.note||'Status updated')}</small></div>`).join('');
  $('trackResult').innerHTML=`<div class="result-card"><span class="pill">${escapeHtml(data.status)}</span><h3>${escapeHtml(data.title)}</h3><small>${escapeHtml(data.reference_id)} · ${escapeHtml(new Date(data.created_at).toLocaleString())}</small><p>${escapeHtml(data.category)} · ${escapeHtml(data.locality)}</p><p>${escapeHtml(data.description)}</p><div class="timeline">${history}</div>${data.latitude&&data.longitude?`<a class="call-link" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${data.latitude},${data.longitude}">Open complaint location ↗</a>`:''}</div>`;
}
window.trackComplaint=trackComplaint;

async function signInAdmin() {
  if (!supabase) return setMessage('adminAuthMessage','Supabase environment variables are not configured.',true);
  setMessage('adminAuthMessage','Signing in…');
  const {data,error}=await supabase.auth.signInWithPassword({email:$('adminEmail').value.trim(),password:$('adminPassword').value});
  if (error) return setMessage('adminAuthMessage',error.message,true);
  session=data.session;
  await refreshAdmin();
}
async function refreshAdmin() {
  if (!session || !supabase) return;
  const {data:admin,error:adminError}=await supabase.from('admin_users').select('user_id,display_name,is_active').eq('user_id',session.user.id).eq('is_active',true).maybeSingle();
  if (adminError || !admin) {
    await supabase.auth.signOut(); session=null;
    $('adminDashboard').hidden=true; $('adminLogin').hidden=false;
    return setMessage('adminAuthMessage','This account is not authorized as a NagarSeva administrator.',true);
  }
  $('adminLogin').hidden=true; $('adminDashboard').hidden=false;
  $('adminIdentity').textContent=admin.display_name||session.user.email;
  await loadAdminComplaints();
}
async function loadAdminComplaints() {
  const {data,error}=await supabase.from('complaints').select('id,reference_id,category,title,description,urgency,locality,landmark,citizen_name,contact,latitude,longitude,photo_path,status,created_at,updated_at').order('created_at',{ascending:false}).limit(250);
  if (error) return setMessage('adminActionMessage',error.message,true);
  adminComplaints=data||[]; renderAdminComplaints();
}
function renderAdminComplaints() {
  const q=$('adminSearch').value.toLowerCase(), filter=$('adminStatusFilter').value;
  const list=adminComplaints.filter(c=>(!filter||c.status===filter)&&[c.reference_id,c.category,c.title,c.locality].join(' ').toLowerCase().includes(q));
  if (!list.length) { $('adminComplaintList').innerHTML='<div class="empty">No complaints match this filter.</div>'; return; }
  $('adminComplaintList').innerHTML=list.map(c=>`<article class="admin-complaint" data-id="${c.id}">
    <div class="admin-complaint-head"><div><span class="pill">${escapeHtml(c.status)}</span><h3>${escapeHtml(c.title)}</h3><small>${escapeHtml(c.reference_id)} · ${escapeHtml(new Date(c.created_at).toLocaleString())}</small></div><b>${escapeHtml(c.urgency)}</b></div>
    <p>${escapeHtml(c.category)} · ${escapeHtml(c.locality)} ${c.landmark?'· '+escapeHtml(c.landmark):''}</p>
    <p>${escapeHtml(c.description)}</p><p>Citizen: ${escapeHtml(c.citizen_name||'Not provided')} · Contact: ${escapeHtml(c.contact||'Not provided')}</p>
    ${c.latitude&&c.longitude?`<a href="https://www.google.com/maps?q=${c.latitude},${c.longitude}" target="_blank" rel="noopener">View location ↗</a>`:''}
    ${c.photo_path?`<button class="btn light small" data-photo="${escapeHtml(c.photo_path)}" type="button">View evidence</button>`:''}
    <div class="admin-controls"><label>Update status<select class="status-select">${statuses.map(s=>`<option ${s===c.status?'selected':''}>${s}</option>`).join('')}</select></label><label>Action note<textarea class="status-note" maxlength="500" placeholder="Describe the action taken"></textarea></label><button class="btn primary small save-status" type="button">Save update</button></div>
  </article>`).join('');
  $('adminComplaintList').querySelectorAll('.save-status').forEach(button=>button.addEventListener('click',async()=>{
    const card=button.closest('.admin-complaint'), id=card.dataset.id, status=card.querySelector('.status-select').value, note=card.querySelector('.status-note').value.trim();
    if (!note) return setMessage('adminActionMessage','Please enter an action note before updating.',true);
    button.disabled=true;
    const {error}=await supabase.rpc('admin_update_complaint',{p_complaint_id:id,p_status:status,p_note:note});
    if (error) setMessage('adminActionMessage',error.message,true);
    else {
      setMessage('adminActionMessage','Complaint status and action history updated.');
      await loadAdminComplaints();
    }
    button.disabled=false;
  }));
  $('adminComplaintList').querySelectorAll('[data-photo]').forEach(button=>button.addEventListener('click',async()=>{
    const {data,error}=await supabase.storage.from('complaint-evidence').createSignedUrl(button.dataset.photo,60);
    if (error) return setMessage('adminActionMessage',error.message,true);
    window.open(data.signedUrl,'_blank','noopener');
  }));
}
async function signOutAdmin() {
  await supabase?.auth.signOut(); session=null;
  $('adminDashboard').hidden=true; $('adminLogin').hidden=false;
  setMessage('adminAuthMessage','You have signed out.');
}

function renderDirectory() {
  const officers=[
    ['Roads Department Desk','Public service desk','Roads','Greater Noida'],
    ['Sanitation Department Desk','Public service desk','Sanitation','Greater Noida'],
    ['Streetlight Department Desk','Public service desk','Streetlights','Greater Noida'],
    ['Drainage Department Desk','Public service desk','Drainage','Greater Noida'],
    ['Water Supply Desk','Department contact','Water Supply','Greater Noida']
  ];
  const q=$('directorySearch').value.toLowerCase(), filter=$('directoryFilter').value;
  const filtered=officers.filter(o=>(!filter||o[2]===filter)&&o.join(' ').toLowerCase().includes(q));
  $('directoryGrid').innerHTML=filtered.map(o=>`<article class="officer-card"><div class="officer-avatar">${o[0].split(' ').map(x=>x[0]).slice(0,2).join('')}</div><h3>${escapeHtml(o[0])}</h3><div class="designation">${escapeHtml(o[1])}</div><span class="department-tag">${escapeHtml(o[2])}</span><p>Area: ${escapeHtml(o[3])}<br>Verified public contact details not configured.</p><span class="call-link disabled">☎ Contact not verified</span></article>`).join('')||'<div class="empty">No matching contacts.</div>';
}
function renderHelplines() {
  const lines=[['🆘','All emergencies','Police, fire and medical emergency','112'],['🚑','Ambulance','Ambulance assistance','108'],['🚒','Fire & rescue','Fire emergency','101'],['👩','Women helpline (UP)','Women safety assistance','1090'],['🧒','Child helpline','Child protection support','1098'],['💻','Cyber crime','Cyber financial fraud / crime','1930'],['🏛️','UP CM helpline','State public grievance assistance','1076'],['🛡️','National consumer helpline','Consumer grievances','1915']];
  $('helplineGrid').innerHTML=lines.map(h=>`<article class="helpline"><div class="h-icon">${h[0]}</div><h3>${h[1]}</h3><p>${h[2]}</p><a href="tel:${h[3]}">${h[3]}<span>↗</span></a></article>`).join('');
}
function setup() {
  $('complaintForm').addEventListener('submit',submitComplaint);
  $('directorySearch').addEventListener('input',renderDirectory);
  $('directoryFilter').addEventListener('change',renderDirectory);
  $('trackId').addEventListener('keydown',e=>{if(e.key==='Enter')trackComplaint();});
  $('trackToken').addEventListener('keydown',e=>{if(e.key==='Enter')trackComplaint();});
  $('adminLoginButton').addEventListener('click',signInAdmin);
  $('adminSignOut').addEventListener('click',signOutAdmin);
  $('adminSearch').addEventListener('input',renderAdminComplaints);
  $('adminStatusFilter').addEventListener('change',renderAdminComplaints);
  $('complaintList').innerHTML='<div class="empty">Complaint details are private. Use your reference ID and private tracking code to track a report.</div>';
  if (!configured) setMessage('formMessage','Setup required: configure Supabase URL and publishable/anon key before accepting complaints.',true);
  initMaps(); renderDirectory(); renderHelplines();
  if (supabase) supabase.auth.getSession().then(({data})=>{session=data.session;if(session)refreshAdmin();});
}
document.addEventListener('DOMContentLoaded',setup);
