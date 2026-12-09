'use strict';
const $ = selector => document.querySelector(selector);
const nav = $('#nav');
const view = $('#view');
const login = $('#login');
const message = $('#message');
const shifts = ['Manhã (9h às 13h)', 'Noite (19h às 22h)'];
const registrationStatuses = ['Aguardando documentação', 'Documentação completa', 'Cadastro cancelado'];
const statuses = { pending:'Pendente', draft:'Em andamento', done:'Concluído' };
const tabs = { central:'Central', registration:'Cadastro de Senha', form:'Formulário do candidato', interview:'Entrevista', class:'Turma', reports:'Relatórios' };
const reports = { candidate:'Relatório do candidato', internal:'Relatório interno completo', consolidated:'Consolidado da turma', missing:'Faltantes', map:'Mapa Forms', sheet:'Planilha de cadastros' };
const classFields = { code:'Código da turma', course:'Curso', shift:'Turno', period:'Período', teachers:'Docentes', responsible:'Responsável pelo preenchimento', date:'Data do preenchimento' };
const noteGroups = {
  perception:['Percepções da entrevista',{ general:'Observações gerais', profile:'Percepção de perfil comportamental', strengths:'Possíveis pontos fortes', attention:'Possíveis pontos de atenção', support:'Necessidade de acompanhamento', work:'Interferência do trabalho' }],
  diary:['Diário de bordo da turma',{ general:'Observações gerais', strategies:'Estratégias e encaminhamentos' }],
  individual:['Acompanhamento individual',{ general:'Observações gerais', progress:'Avanços observados', difficulties:'Dificuldades recorrentes', minutes:'Registros formalizados em ata', skills:'Competências em desenvolvimento' }]
};
const sectionLabels = { A:'Identificação', B:'Rotina e rede de apoio', C:'Horários e compromissos', D:'Histórico de estudos', E:'Situações e atitudes', F:'Expectativas sobre o curso' };
let state, map, selected, classId, registrationId, noteCandidateId, tab = 'central', report = 'candidate', filter = {};
let busy = false;
let dirty = false;
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const btn = (text, attrs = '', type = '') => `<button type="button" class="${type}" ${attrs}>${esc(text)}</button>`;
const submit = (text, value = '') => `<button class="primary" name="submit" value="${value}">${text}</button>`;
const panel = (title, body, cls = '') => `<section class="panel ${cls}"><h2>${title}</h2>${body}</section>`;
const input = (key,label,value='',attrs='') => `<label>${esc(label)}<input name="${key}" value="${esc(value)}" ${attrs}></label>`;
const area = (key,label,value='',attrs='maxlength="4000"') => `<label>${esc(label)}<textarea name="${key}" ${attrs}>${esc(value)}</textarea></label>`;
const option = (key,label,value) => `<option value="${esc(key)}" ${String(key) === String(value) ? 'selected' : ''}>${esc(label)}</option>`;
const select = (key,label,options,value='',placeholder='Selecione') => `<label>${esc(label)}<select name="${key}">${option('',placeholder,value)}${options.map(choice => Array.isArray(choice) ? option(...choice,value) : option(choice,choice,value)).join('')}</select></label>`;
const table = (headers,rows) => rows.length ? `<div class="table-wrap"><table><thead><tr>${headers.map(item=>`<th scope="col">${esc(item)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(item=>`<td>${item}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="empty">Nenhum registro.</p>';
const candidate = id => state.candidates.find(item=>item.id===id);
const classById = id => state.classes.find(item=>item.id===id);
const classOptions = () => state.classes.map(item=>[item.id,item.code+' · '+item.data.course]);
const candidateOptions = rows => rows.map(item=>[item.id,`${item.ticket} · ${item.registration.name}`]);
const candidateSelect = (rows,value=selected,key='candidate') => select(key,'Número da senha / candidato',candidateOptions(rows),value,'Selecione um cadastro');
const isLowFrequency = row => row.frequency != null && Number(row.frequency) < 75;
const eligible = item => item.form_status === 'done' && item.registration.status !== 'Cadastro cancelado';
const status = (item,key) => key === 'form_status' && item[key] === 'pending' ? 'Não iniciado' : statuses[item[key]];
const retain = () => !dirty || confirm('Descartar as alterações ainda não salvas nesta tela?');

function notify(text='',error=false) {
  message.textContent=text;
  message.hidden=!text;
  message.classList.toggle('error',error);
}
function showLogin() {
  state = null;
  selected = classId = registrationId = noteCandidateId = undefined;
  tab = 'central';
  report = 'candidate';
  filter = {};
  dirty = false;
  login.hidden=false;
  nav.hidden=true;
  $('#account').hidden=true;
  view.replaceChildren();
}
async function api(url,method='GET',data) {
  const response=await fetch('/api'+url, {
    method, cache:'no-store',
    ...(method==='GET' ? {} : { headers:{'Content-Type':'application/json'},body:JSON.stringify(data ?? {}) })
  });
  const payload=await response.json();
  if (!response.ok) {
    if (response.status===401) showLogin();
    throw new Error(payload.error);
  }
  return payload;
}
async function reload() {
  state=await api('/state');
  login.hidden=true;
  nav.hidden=false;
  $('#account').hidden=false;
  $('#username').textContent=state.user;
  render();
}
function render() {
  dirty=false;
  nav.innerHTML=Object.entries(tabs).map(([key,label])=>btn(label,`data-tab="${key}" ${tab===key?'aria-current="page"':''}`)).join('');
  view.innerHTML=({central,registration,form:()=>answers('form'),interview:()=>answers('interview'),class:classes,reports:reportView})[tab]();
}
function central() {
  const all=state.candidates;
  const count=(key,value)=>all.filter(item=>item[key]===value).length;
  const cards=[
    ['Cadastros',all.length],['Formulários não iniciados',count('form_status','pending')],
    ['Formulários em andamento',count('form_status','draft')],['Formulários concluídos',count('form_status','done')],
    ['Entrevistas pendentes',count('interview_status','pending')],['Entrevistas em andamento',count('interview_status','draft')],
    ['Entrevistas concluídas',count('interview_status','done')],['Frequência abaixo de 75%',all.filter(isLowFrequency).length]
  ];
  const chart=(title,items)=>panel(title,items.map(([label,value])=>`<div class="bar"><span>${label}</span><meter min="0" max="${Math.max(1,all.length)}" value="${value}" aria-label="${label}"></meter><strong>${value}</strong></div>`).join(''));
  const frequency=all.filter(item=>item.frequency!=null);
  return panel('Central','<p class="eyebrow">Visão do ciclo</p><div class="metrics">'+cards.map(([label,value])=>`<div class="metric">${label}<strong>${value}</strong></div>`).join('')+'</div>')+
    '<div class="grid">'+chart('Formulários do candidato',cards.slice(1,4).map(([label,value])=>[label.replace('Formulários ',''),value]))+
    chart('Entrevistas',cards.slice(4,7).map(([label,value])=>[label.replace('Entrevistas ',''),value]))+
    panel('Distribuição de risco','<p class="muted">Risco não avaliado. A classificação depende de critérios definidos pela equipe.</p>')+
    chart('Situação de frequência',[
      ['Abaixo de 75%',frequency.filter(isLowFrequency).length],
      ['75% a 80%',frequency.filter(item=>Number(item.frequency)>=75 && Number(item.frequency)<=80).length],
      ['Acima de 80%',frequency.filter(item=>Number(item.frequency)>80).length],
      ['Sem dados',all.length-frequency.length]
    ])+'</div>'+panel('Próximos passos','<p>Cadastre a senha, conclua o formulário e abra a entrevista.</p><div class="actions">'+btn('Cadastrar senha','data-tab="registration"','primary')+btn('Ver fila','data-tab="interview"')+btn('Atualizar registros','data-action="reload"')+'</div>');
}
function badges(item) {
  const age=item.form.A2;
  return [age!=null && age<16?'Menor de 16':age!=null && age<18?'Menor de 18':'',isLowFrequency(item)?'Risco de reprovação por frequência':''].filter(Boolean).map(text=>` <span class="pill alert">${text}</span>`).join('');
}
function registration() {
  const item=candidate(registrationId);
  const data=item?.registration || {};
  const rows=state.candidates.filter(row=>!filter.shift || row.registration.shift===filter.shift);
  return '<div class="grid">'+panel('Cadastro de Senha',`<form data-form="registration">
    ${input('ticket','Número da senha · 1 a 1000',item?.ticket,'type="number" min="1" max="1000" required')}
    ${input('name','Candidato · até 80 caracteres',data.name,'maxlength="80" required')}
    ${select('shift','Horário do curso',shifts,data.shift)}
    ${area('documentation','Status da documentação',data.documentation)}
    ${select('status','Situação do cadastro',registrationStatuses,data.status || registrationStatuses[0])}
    <div class="actions">${submit('Salvar cadastro')}${btn('Novo','data-action="new"')}</div></form>`)+
    panel('Vínculo do ciclo','<p>O número da senha vincula cadastro, formulário, entrevista e acompanhamento. As iniciais são geradas automaticamente.</p>')+'</div>'+
    panel('Cadastros',select('shiftFilter','Filtrar por horário do curso',shifts,filter.shift,'Todos os horários')+
    table(['Senha','Iniciais','Horário','Documentação','Situação','Formulário','Entrevista','Ações'],rows.map(row=>[
      row.ticket+badges(row),esc(row.registration.initials),esc(row.registration.shift),esc(row.registration.documentation||'—'),esc(row.registration.status),status(row,'form_status'),status(row,'interview_status'),
      btn('Formulário',`data-tab="form" data-id="${row.id}"`)+btn('Entrevista',`data-tab="interview" data-id="${row.id}"`)+btn('Editar',`data-action="edit" data-id="${row.id}"`)+btn('Excluir',`data-action="delete" data-id="${row.id}"`,'danger')
    ])));
}
function fields(stage) {
  return map.filter(([, ,key])=>key!=='—' && key!=='numero_senha' && !key.startsWith('Candidato') && key.startsWith('M2-')===(stage==='interview'));
}
function answers(stage) {
  const interview=stage==='interview';
  const rows=interview?state.candidates.filter(eligible):state.candidates;
  const item=rows.find(row=>row.id===selected);
  const title=interview?'Entrevista':'Formulário do Candidato';
  let output='';
  if (interview) {
    const queue=(key,label)=>{
      const list=rows.filter(row=>row.interview_status===key);
      return `<div><h3>${label} · ${list.length}</h3>${list.length?list.map(row=>btn(`${row.ticket} · ${row.registration.initials}`,`data-tab="interview" data-id="${row.id}"`)).join(' '):'<p class="muted">Nenhum registro.</p>'}</div>`;
    };
    output=panel('Fila de entrevistas','<div class="grid">'+queue('pending','Prontos para entrevista')+queue('draft','Em andamento')+queue('done','Concluídas')+'</div>');
  }
  let body=candidateSelect(rows);
  if (!item) return output+panel(title,body+`<p class="muted">${interview?'Selecione um candidato com formulário concluído.':'Selecione um cadastro para abrir o formulário.'}</p>`);
  const values=item[stage];
  const groups={};
  for (const [,label,key,note] of fields(stage)) {
    const group=interview? (Number(key.split('-')[1])<=25?'Atividades e modelo de aprendizagem':'Estágio, decisão e registro') : sectionLabels[key[0]];
    let field;
    if (key==='A2' || key==='D1') field=input(key,label,values[key],`type="number" min="0" max="${key==='A2'?120:10}"`);
    else if (key==='M2-45') field=input(key,label,values[key]||state.today,'type="date"');
    else if (key==='M2-44') field=input(key,label,values[key]||state.user,'maxlength="128"');
    else field=note==='Múltipla escolha'?area(key,label+' · uma opção por linha',(values[key]||[]).join('\n')):area(key,label,values[key]);
    (groups[group] ??= []).push(field);
  }
  if (!interview) groups.Identificação.unshift(input('name','Nome completo',item.registration.name,'readonly'));
  if (interview && item.form.F1) body+=`<p class="muted">Dia a dia imaginado (F1) · ${esc(item.form.F1)}</p>`;
  body+=`<p class="pill">${status(item,stage+'_status')}</p><form data-form="${stage}">
    ${Object.entries(groups).sort((a,b)=>interview?0:Object.values(sectionLabels).indexOf(a[0])-Object.values(sectionLabels).indexOf(b[0])).map(([label,items])=>`<fieldset><legend>${label}</legend>${items.join('')}</fieldset>`).join('')}
    <div class="actions">${item[stage+'_status']!=='done'?submit('Salvar rascunho','draft'):''}${submit(item[stage+'_status']==='done'?'Atualizar respostas':'Concluir','done')}</div></form>`;
  return output+panel(title,body);
}
function classes() {
  const klass=classById(classId);
  const data=klass?.data || {course:'Técnico em Enfermagem',date:state.today};
  let body=select('classPick','Turma',classOptions(),classId,'Nova turma')+`<form data-form="class"><div class="grid">`+
    Object.entries(classFields).map(([key,label])=>key==='shift'?select(key,label,shifts,data[key]):input(key,label,data[key],key==='date'?'type="date"': key==='code' || key==='course'?'required':'')).join('')+
    '</div>'+submit('Salvar identificação')+'</form>';
  if (!klass) return panel('Identificação da turma',body);
  const linked=state.candidates.filter(row=>row.class_id===classId);
  const picked=candidate(noteCandidateId);
  body+=table(['Senha','Aluno','Frequência'],linked.map(row=>[row.ticket,esc(row.registration.name),row.frequency==null?'—':esc(row.frequency)+'%']));
  body+=`<form data-form="link"><div class="grid">${candidateSelect(state.candidates,noteCandidateId,'linkCandidate')}${input('frequency','Frequência (%)',picked?.class_id===classId?picked.frequency:'','type="number" min="0" max="100" step="0.01"')}</div>${submit('Salvar vínculo e frequência')}</form>`;
  return panel('Identificação da turma',body)+Object.entries(noteGroups).map(([kind,[title,labels]])=>{
    const notes=state.notes.filter(row=>row.class_id===classId && row.kind===kind);
    const form=`<form data-form="note" data-kind="${kind}">${candidateSelect(linked,noteCandidateId,'noteCandidate')}
      ${linked.some(row=>row.id===noteCandidateId)?'<div class="grid">'+Object.entries(labels).map(([key,label])=>area(key,label)).join('')+'</div>'+submit('Registrar'):''}</form>`;
    return panel(title,table(['Senha','Aluno','Responsável','Data',...Object.values(labels)],notes.map(row=>[
      candidate(row.candidate_id)?.ticket??'—',esc(candidate(row.candidate_id)?.registration.name),esc(row.username),esc(new Date(row.created_at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})),...Object.keys(labels).map(key=>esc(row.data[key]||'—'))
    ]))+form);
  }).join('');
}
function reportView() {
  const controls=Object.entries(reports).map(([key,label])=>btn(label,`data-report="${key}" ${report===key?'aria-current="page"':''}`)).join('');
  const picker=select('reportClass','Turma',classOptions(),classId,'Todas as turmas');
  const rows=state.candidates.filter(row=>!classId || row.class_id===classId);
  const item=candidate(selected);
  let content='';
  if (report==='map') {
    content=panel('Mapa Forms · questões 1 a 92','<p>Forms 1–6: identificação e privacidade; 7–12: Formulário do Candidato, bloco F; 13–17: Entrevista, Atos 2 e 3; 48–60: deslocadas para Formulário do Candidato. Consolide colunas de múltipla escolha em listas. Telefone, e-mail e autorização de contato são descartados.</p>'+
      table(['Forms','Enunciado resumido','Destino no sistema','Observação'],map.map(row=>row.map(esc))));
  } else if (report==='sheet') {
    const sheet=rows.filter(row=>(!filter.shift || row.registration.shift===filter.shift) && (!filter.status || row.registration.status===filter.status));
    const params=new URLSearchParams();
    if (classId) params.set('classId',classId);
    if (filter.shift) params.set('shift',filter.shift);
    if (filter.status) params.set('status',filter.status);
    content=panel('Planilha de cadastros',`<div class="grid no-print">${picker}${select('shiftFilter','Horário',shifts,filter.shift,'Todos os horários')}${select('statusFilter','Situação',registrationStatuses,filter.status,'Todas as situações')}</div>
      <a class="button primary no-print" href="/api/export.xlsx?${esc(params.toString())}" download>Baixar Excel</a>`+
      table(['Senha','Iniciais','Turma','Horário','Situação','Formulário','Entrevista','Frequência'],sheet.map(row=>[row.ticket,esc(row.registration.initials),esc(classById(row.class_id)?.code||'—'),esc(row.registration.shift),esc(row.registration.status),status(row,'form_status'),status(row,'interview_status'),row.frequency==null?'—':esc(row.frequency)+'%'])));
  } else if (report==='consolidated' || report==='missing') {
    const list=report==='missing'?rows.filter(row=>row.registration.status!=='Cadastro cancelado' && row.interview_status!=='done'):rows;
    content=panel(reports[report],`<div class="no-print">${picker}</div>`+table(['Senha','Iniciais','Formulário','Entrevista','Frequência'],list.map(row=>[row.ticket,esc(row.registration.initials),status(row,'form_status'),status(row,'interview_status'),row.frequency==null?'—':esc(row.frequency)+'%'])));
  } else {
    const internal=report==='internal';
    content=panel(reports[report],`<div class="no-print">${candidateSelect(state.candidates)}</div>`+(item?
      `<h3>${esc(item.registration.name)} · senha ${item.ticket}</h3><p>${esc(item.registration.shift)} · ${esc(item.registration.status)}</p>`+
      table(['Campo','Resposta'],['form',...(internal?['interview']:[])].flatMap(stage=>fields(stage).filter(([, ,key])=>Object.hasOwn(item[stage],key)).map(([,label,key])=>[esc(label),esc(Array.isArray(item[stage][key])?item[stage][key].join(', '):item[stage][key])])))+
      (internal?'<h3>Acompanhamento</h3>'+table(['Registro','Responsável','Detalhes'],state.notes.filter(note=>note.candidate_id===item.id).map(note=>[esc(noteGroups[note.kind][0]),esc(note.username),Object.entries(note.data).filter(([,value])=>value).map(([key,value])=>`<div><strong>${esc(noteGroups[note.kind][1][key])}</strong> ${esc(value)}</div>`).join('')])):'')
      :'<p class="muted">Selecione um cadastro para gerar este relatório.</p>'));
  }
  return `<div class="no-print">${panel('Relatórios','<div class="actions">'+controls+'</div>')}</div>${content}${btn('Imprimir relatório','data-action="print"','primary no-print')}`;
}
async function perform(task,success,control) {
  if (busy) return;
  busy=true;
  if (control) control.disabled=true;
  notify();
  try {
    await task();
    if (success) notify(success);
  } catch (error) {
    notify(error.message || 'Não foi possível concluir a operação.',true);
  } finally {
    if (control) control.disabled=false;
    busy=false;
  }
}
document.addEventListener('click',event=>{
  const control=event.target.closest('button');
  if (!control || busy) return;
  const {tab:target,action,id,report:reportTarget}=control.dataset;
  if (control.id==='logout') {
    if (retain()) perform(async()=>{await api('/logout','POST'); showLogin();},'',control);
    return;
  }
  if (action==='print') { window.print(); return; }
  if (!(target || action || reportTarget) || !retain()) return;
  notify();
  if (target) { tab=target; if (id) selected=Number(id); render(); }
  if (reportTarget) { report=reportTarget; render(); }
  if (action==='new' || action==='edit') {
    registrationId=action==='edit'?Number(id):undefined;
    render();
    view.querySelector('input')?.focus();
    view.scrollIntoView({block:'start'});
  }
  if (action==='reload') perform(reload,'Registros atualizados.',control);
  if (action==='delete') {
    const item=candidate(Number(id));
    const value=prompt('A exclusão também apaga respostas e anotações deste candidato. Digite o número da senha para confirmar.');
    if (value===null) return;
    if (value.trim()!==String(item.ticket)) return notify('A senha informada não confere.',true);
    perform(async()=>{
      await api('/registration/'+id,'DELETE',{ticket:item.ticket,version:item.version});
      if (registrationId===item.id) registrationId=undefined;
      await reload();
    },'Cadastro excluído.',control);
  }
});
view.addEventListener('input',event=>{
  if (event.target.closest('form') && !['linkCandidate','noteCandidate'].includes(event.target.name)) dirty=true;
});
view.addEventListener('change',event=>{
  const {name,value}=event.target;
  const pickers=['candidate','classPick','reportClass','linkCandidate','noteCandidate','shiftFilter','statusFilter'];
  if (!pickers.includes(name)) return;
  if (busy || !retain()) {
    const prior={candidate:selected,classPick:classId,reportClass:classId,linkCandidate:noteCandidateId,noteCandidate:noteCandidateId,shiftFilter:filter.shift,statusFilter:filter.status};
    event.target.value=prior[name]||'';
    return;
  }
  const id=Number(value)||undefined;
  if (name==='candidate') selected=id;
  if (name==='classPick' || name==='reportClass') { classId=id; noteCandidateId=undefined; }
  if (name==='linkCandidate' || name==='noteCandidate') noteCandidateId=id;
  if (name==='shiftFilter') filter.shift=value;
  if (name==='statusFilter') filter.status=value;
  render();
  view.querySelector(`select[name="${name}"]`)?.focus({preventScroll:true});
});
document.addEventListener('submit',event=>{
  event.preventDefault();
  if (busy) return;
  const form=event.target;
  const data=Object.fromEntries(new FormData(form));
  const type=form.dataset.form;
  perform(async()=>{
    if (form.id==='login-form') {
      await api('/login','POST',data);
      form.reset();
    }
    if (type==='registration') {
      const current=candidate(registrationId);
      const saved=await api('/registration','POST',{...data,ticket:Number(data.ticket),id:current?.id,version:current?.version});
      registrationId=saved.id;
    }
    if (type==='form' || type==='interview') {
      const payload={};
      for (const [, ,key,note] of fields(type)) {
        const value=data[key]?.trim();
        if (!value) continue;
        if (key==='A2' || key==='D1') payload[key]=Number(value);
        else if (note==='Múltipla escolha') payload[key]=value.split(/\r?\n/).map(item=>item.trim()).filter(Boolean);
        else payload[key]=value;
      }
      await api(`/answers/${type}/${selected}`,'PUT',{answers:payload,status:event.submitter?.value || 'draft',version:candidate(selected).version});
    }
    if (type==='class') {
      const saved=await api('/classes','POST',{...data,id:classId,version:classById(classId)?.version});
      classId=saved.id;
    }
    if (type==='link') {
      const current=candidate(Number(data.linkCandidate));
      if (!current) throw new Error('Selecione um cadastro.');
      await api('/class-link','PUT',{id:current.id,classId,version:current.version,frequency:data.frequency===''?null:Number(data.frequency)});
    }
    if (type==='note') {
      await api('/notes','POST',{...data,kind:form.dataset.kind,classId,candidateId:Number(data.noteCandidate)});
    }
    dirty=false;
    await reload();
  },form.id==='login-form'?'':'Registro salvo.',event.submitter);
});
window.addEventListener('beforeunload',event=>{
  if (dirty) event.preventDefault();
});
(async()=>{
  try {
    const response=await fetch('/mapa.json');
    if (!response.ok) throw new Error('Não foi possível carregar o Mapa Forms.');
    map=await response.json();
    await reload();
  } catch (error) {
    showLogin();
    if (error.message!=='Entre para acessar o sistema.') notify(error.message,true);
  }
})();
