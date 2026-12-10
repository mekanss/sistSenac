'use strict';
const $ = selector => document.querySelector(selector);
const nav = $('#nav');
const view = $('#view');
const login = $('#login');
const message = $('#message');
const shifts = ['Manhã (9h às 13h)', 'Noite (19h às 22h)'];
const registrationStatuses = ['Aguardando documentação', 'Documentação completa', 'Documentação pendente', 'Cadastro cancelado'];
const studentStatuses = ['Cursando','Aprovado','Reprovado por frequência','Reprovado por competência','Evadido','Transferido','Trancado'];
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
let state, map, newMap, questions, selected, classId, registrationId, noteCandidateId, tab = 'central', report = 'candidate', filter = {};
let busy = false;
let saveTimer;
let answerEdit = 0;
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
  clearTimeout(saveTimer);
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
  clearTimeout(saveTimer);
  dirty=false;
  nav.innerHTML=Object.entries(tabs).filter(([key])=>key!=='registration' || state.role!=='viewer').map(([key,label])=>btn(label,`data-tab="${key}" ${tab===key?'aria-current="page"':''}`)).join('');
  view.innerHTML=({central,registration,form:()=>answers('form'),interview:()=>answers('interview'),class:classes,reports:reportView})[tab]();
  if (state.role!=='admin') {
    view.querySelectorAll('[data-action="delete"]').forEach(button=>button.remove());
    view.querySelectorAll('form').forEach(form=>{
      if (state.role==='viewer' || tab==='class') {
        form.querySelectorAll('input, textarea, select, button').forEach(control=>{
          if (!['noteCandidate','linkCandidate'].includes(control.name)) control.disabled=true;
        });
      }
    });
    if (state.role==='viewer') view.querySelectorAll('[data-tab="registration"]').forEach(button=>button.remove());
  }
  updateAge();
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
    panel('Risco · avaliação parcial',`<p class="muted">${all.filter(row=>row.risk.factors.length).length} cadastro(s) com pontos de atenção pelas regras confirmadas. A classificação final depende da tabela completa de pesos.</p>`)+
    chart('Situação de frequência',[
      ['Abaixo de 75%',frequency.filter(isLowFrequency).length],
      ['75% a 80%',frequency.filter(item=>Number(item.frequency)>=75 && Number(item.frequency)<=80).length],
      ['Acima de 80%',frequency.filter(item=>Number(item.frequency)>80).length],
      ['Sem dados',all.length-frequency.length]
    ])+'</div>'+panel('Próximos passos','<p>Cadastre a senha, conclua o formulário e abra a entrevista.</p><div class="actions">'+btn('Cadastrar senha','data-tab="registration"','primary')+btn('Ver fila','data-tab="interview"')+btn('Atualizar registros','data-action="reload"')+'</div>');
}
function badges(item) {
  const age=item.form.A2;
  return [age!=null && age<16?'Menor de 16':age!=null && age<18?'Menor de 18':'',isLowFrequency(item)?'Risco de reprovação por frequência':item.frequency!=null && Number(item.frequency)<=80?'Atenção à frequência':'',item.tracking?.studentStatus==='Evadido'?'Evadido':''].filter(Boolean).map(text=>` <span class="pill alert">${text}</span>`).join('');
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
const schemaVersion = values => values._version === 2 || Object.keys(values).length === 0 ? 2 : 1;
const newFields = stage => Object.entries(questions).filter(([key])=>key.startsWith('M2-')===(stage==='interview'));
const decisions = ['Mantida a matrícula','Mantida com acompanhamento','Orientado a outro curso','Em análise','Desistência'];
const interviewActs = [
  [3,'Ato 2 · A profissão'],[6,'Ato 3 · A realidade da área'],[26,'Ato 4 · O curso'],
  [37,'Ato 5 · As exigências acadêmicas'],[46,'Ato 6 · Devolutiva e decisão']
];
const actGuidance = {
  'Ato 2 · A profissão':'Apresente as atribuições do técnico, a atuação sob supervisão do enfermeiro e os pilares de humanização, segurança do paciente e postura profissional.',
  'Ato 3 · A realidade da área':'Converse sobre biossegurança, exposição a situações difíceis e o impacto emocional da rotina profissional.',
  'Ato 4 · O curso':'Apresente a metodologia ativa, as atividades práticas, o Projeto Integrador e o papel de docentes e alunos.',
  'Ato 5 · As exigências acadêmicas':'Revise a frequência mínima de 75% e as 400 horas de estágio nos campos indicados pelo Senac, que podem ocorrer em turno diferente das aulas.',
  'Ato 6 · Devolutiva e decisão':'Retome os pontos discutidos e registre a decisão após ouvir o candidato.'
};
function checks(key, label, options, values, radio = false) {
  return `<fieldset class="choices"><legend>${esc(label)}</legend><div>${options.map(value=>`<label><input type="${radio?'radio':'checkbox'}" name="${esc(key)}" value="${esc(value)}" ${values.includes(value)?'checked':''}> ${esc(value)}</label>`).join('')}</div></fieldset>`;
}
function fieldV2(key,field,values,item) {
  const {label,type,required,options,help}=field;
  const title=label+(required?' · obrigatório':'');
  const value=values[key];
  let output;
  if (type==='multi') output=checks(key,title,options,value||[]);
  else if (type==='choice') output=select(key,title,options,value);
  else if (type==='scale') output=checks(key,title,Array.from({length:11},(_,i)=>String(i)),value==null?[]:[String(value)],true);
  else if (type==='integer') output=input(key,title,value,'type="number" min="14" max="99"');
  else if (type==='date') output=input(key,title,value||state.today,'type="date"');
  else if (type==='name') output=input(key,title,item.registration.name,'readonly');
  else if (type==='user') output=input(key,title,value||state.user,'readonly');
  else output=area(key,title,value);
  return output+(help?`<p class="muted">${esc(help)}</p>`:'');
}
function riskPanel(item, formOnly=false) {
  const factors=item.risk.factors.filter(factor=>!formOnly || factor.stage==='form').sort((a,b)=>b.points-a.points);
  return '<p class="muted">Avaliação parcial · '+(factors.length ? factors.reduce((sum,f)=>sum+f.points,0)+' pontos pelas regras documentadas.' : 'Nenhum ponto identificado pelas regras documentadas.')+' Classificação final pendente.</p>'+
    (factors.length?table(['Questão','Ponto de atenção','Dimensão','Pontos'],factors.map(f=>[esc(f.key),esc(f.reason),esc(f.dimension),f.points])):'');
}
function formV2(stage,item) {
  const interview=stage==='interview';
  const values=item[stage];
  const groups={};
  for (const [key,field] of newFields(stage)) {
    const group=interview?interviewActs.find(([max])=>Number(key.slice(3))<=max)[1]:sectionLabels[key[0]];
    (groups[group]??=[]).push(fieldV2(key,field,values,item));
  }
  let opening;
  if (interview) {
    const factors=item.risk.factors.filter(f=>f.stage==='form').sort((a,b)=>b.points-a.points).slice(0,3);
    opening='<fieldset><legend>Preparação · Momento 1</legend>'+riskPanel(item,true)+
      table(['Expectativa sobre o curso (F1)','Atuação do técnico (F2)','Interesse após a apresentação (M2-3)'],[[esc(item.form.F1||'—'),esc(item.form.F2||'—'),esc(values['M2-3']||'—')]])+'</fieldset>'+
      '<fieldset><legend>Ato 1 · Acolhida e retomada</legend>'+
      (factors.length?checks('reviewedPoints','Pontos retomados',factors.map(f=>f.key),values.reviewedPoints??factors.map(f=>f.key)):'')+
      select('availability','Confirmação da disponibilidade',['Confirmado','Corrigido','Não se aplica'],values.availability)+
      area('availabilityNotes','Observações sobre disponibilidade',values.availabilityNotes)+'</fieldset>';
  } else {
    opening='<fieldset><legend>O que você precisa saber antes de responder</legend><ul><li>Curso Técnico em Enfermagem, eixo Ambiente e Saúde.</li><li>1.600 horas em 18 unidades curriculares.</li><li>Aulas de segunda a sexta-feira, das 9h às 13h ou das 19h às 22h.</li><li>400 horas de estágio em quatro momentos, pela manhã ou à tarde, conforme o calendário.</li><li>Frequência mínima de 75%.</li><li>Requisitos de acesso: 16 anos completos e Ensino Médio cursando ou concluído. Menores de 18 precisam de responsável legal na matrícula.</li></ul></fieldset>'+
      '<p class="muted" id="age-alert"></p>';
  }
  return `<p class="pill">${status(item,stage+'_status')}</p><form data-form="${stage}" data-revision="2">${opening}
    ${Object.entries(groups).map(([label,items])=>`<fieldset><legend>${esc(label)}</legend>${actGuidance[label]?`<p class="muted">${esc(actGuidance[label])}</p>`:''}${items.join('')}</fieldset>`).join('')}
    ${interview?select('decision','Decisão da entrevista',decisions,values.decision):''}
    <p class="muted" aria-live="polite" data-autosave></p>
    <div class="actions">${item[stage+'_status']!=='done'?submit('Salvar rascunho','draft'):''}${submit(item[stage+'_status']==='done'?'Atualizar respostas':'Concluir','done')}</div></form>`;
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
  if (item.registration.status==='Cadastro cancelado') return output+panel(title,body+'<p class="pill alert">Cadastro cancelado.</p>');
  if (schemaVersion(item[stage])===2) return output+panel(title,body+formV2(stage,item));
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
  body+=table(['Senha','Aluno','Frequência','Situação','UCs desenvolvidas','UCs pendentes'],linked.map(row=>[
    row.ticket,esc(row.registration.name)+badges(row),row.frequency==null?'—':esc(row.frequency)+'%',esc(row.tracking?.studentStatus||'—'),
    Object.values(row.tracking?.marks||{}).filter(mark=>mark==='D').length,
    (18-Object.values(row.tracking?.marks||{}).filter(mark=>mark==='D').length)+
      (Object.values(row.tracking?.marks||{}).includes('ND')?' <span class="pill danger">ND</span>':'')
  ]));
  const tracking=picked?.class_id===classId?picked.tracking||{}:{};
  const scoring=picked?'<fieldset><legend>Menções por unidade curricular</legend><p class="muted">A, PA e NA durante o processo. D ou ND na conclusão.</p><div class="grid">'+
    Array.from({length:18},(_,index)=>index+1).map(n=>select('uc'+n,'UC '+n,['A','PA','NA','D','ND'],tracking.marks?.[n])).join('')+'</div></fieldset>':'';
  body+=`<form data-form="link"><div class="grid">${candidateSelect(state.candidates,noteCandidateId,'linkCandidate')}${input('frequency','Frequência (%)',picked?.class_id===classId?picked.frequency:'','type="number" min="0" max="100" step="0.01"')}</div>
    ${picked?select('studentStatus','Situação do aluno',studentStatuses,tracking.studentStatus)+area('studentNotes','Observação de acompanhamento',tracking.studentNotes):''}
    ${scoring}${submit('Salvar vínculo e frequência')}</form>`;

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
    content=panel('Mapa Forms · questões 1 a 92','<p>Correspondência com o Microsoft Forms · versão dos anexos.</p>'+
      table(['Forms','Enunciado resumido','Destino no sistema','Observação'],newMap.map(row=>row.map(esc))));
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
    const list=report==='missing'?rows.filter(row=>row.registration.status!=='Cadastro cancelado' && (row.form_status!=='done' || row.interview_status!=='done')):rows;
    const metrics=report==='consolidated'?`<p>${rows.length} cadastro(s) · ${rows.filter(row=>row.form_status==='done').length} formulário(s) concluído(s) · ${rows.filter(row=>row.interview_status==='done').length} entrevista(s) concluída(s) · ${rows.filter(row=>row.tracking?.studentStatus==='Evadido').length} caso(s) de evasão</p>`:'';
    
    content=panel(reports[report],`<div class="no-print">${picker}</div>`+metrics+table(['Senha','Iniciais','Formulário','Entrevista','Frequência','Situação'],list.map(row=>[row.ticket,esc(row.registration.initials),status(row,'form_status'),status(row,'interview_status'),row.frequency==null?'—':esc(row.frequency)+'%',esc(row.tracking?.studentStatus||'—')])));
  } else {
    const internal=report==='internal';
    content=panel(reports[report],`<div class="no-print">${candidateSelect(state.candidates)}</div>`+(item?
      `<h3>${internal?esc(item.registration.name)+' · ':''}Senha ${item.ticket}</h3><p>${esc(item.registration.shift)} · ${esc(item.registration.status)}</p>`+
      table(['Campo','Resposta'],['form',...(internal?['interview']:[])].flatMap(stage=>{
        const values=item[stage];
        const entries=schemaVersion(values)===2?newFields(stage):fields(stage).map(([,label,key])=>[key,{label}]);
        return entries.filter(([key])=>key!=='A1' && Object.hasOwn(values,key)).map(([key,{label}])=>[esc(label),esc(Array.isArray(values[key])?values[key].join(', '):values[key])]);
      }))+
      (internal?'<h3>Avaliação de risco</h3>'+riskPanel(item)+
        (item.interview.decision?`<p>Decisão registrada: ${esc(item.interview.decision)}</p>`:''):'')+
      (internal?'<h3>Acompanhamento</h3>'+table(['Registro','Responsável','Detalhes'],state.notes.filter(note=>note.candidate_id===item.id).map(note=>[esc(noteGroups[note.kind][0]),esc(note.username),Object.entries(note.data).filter(([,value])=>value).map(([key,value])=>`<div><strong>${esc(noteGroups[note.kind][1][key])}</strong> ${esc(value)}</div>`).join('')])):'')
      :'<p class="muted">Selecione um cadastro para gerar este relatório.</p>'));
  }
  return `<div class="no-print">${panel('Relatórios','<div class="actions">'+controls+'</div>')}</div>${content}${btn('Imprimir relatório','data-action="print"','primary no-print')}`;
}
async function perform(task,success,control) {
  if (busy) return;
  clearTimeout(saveTimer);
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
  const form=event.target.closest('form');
  if (form && !['linkCandidate','noteCandidate'].includes(event.target.name)) dirty=true;
  if (event.target.name==='A2') updateAge();
  if (form?.dataset.revision==='2') scheduleSave(form);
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
      await saveAnswers(form,event.submitter?.value || 'draft');
    }
    if (type==='class') {
      const saved=await api('/classes','POST',{...data,id:classId,version:classById(classId)?.version});
      classId=saved.id;
    }
    if (type==='link') {
      const current=candidate(Number(data.linkCandidate));
      if (!current) throw new Error('Selecione um cadastro.');
      await api('/class-link','PUT',{id:current.id,classId,version:current.version,frequency:data.frequency===''?null:Number(data.frequency),studentStatus:data.studentStatus,studentNotes:data.studentNotes,
        marks:Object.fromEntries(Array.from({length:18},(_,i)=>i+1).map(n=>[n,data['uc'+n]||'']))});
    }
    if (type==='note') {
      await api('/notes','POST',{...data,kind:form.dataset.kind,classId,candidateId:Number(data.noteCandidate)});
    }
    dirty=false;
    await reload();
  },form.id==='login-form'?'':'Registro salvo.',event.submitter);
});
function updateAge() {
  const alert=$('#age-alert');
  if (!alert) return;
  const age=view.querySelector('[name=A2]')?.value;
  alert.textContent=age && Number(age)<16?'Atenção: idade abaixo de 16 anos. Menores de 18 precisam de responsável legal na matrícula.':
    age && Number(age)<18?'Atenção: menores de 18 precisam de responsável legal na matrícula.':'';
}
async function saveAnswers(form,status) {
  const stage=form.dataset.form;
  const data=new FormData(form);
  const payload={};
  if (form.dataset.revision==='2') {
    for (const [key,{type}] of newFields(stage)) {
      const value=data.get(key)?.trim();
      if (type==='multi') payload[key]=data.getAll(key);
      else if (value) payload[key]=type==='integer'||type==='scale'?Number(value):value;
    }
    if (stage==='interview') {
      for (const key of ['decision','availability','availabilityNotes']) payload[key]=data.get(key);
      payload.reviewedPoints=data.getAll('reviewedPoints');
    }
  } else {
    for (const [, ,key,note] of fields(stage)) {
      const value=data.get(key)?.trim();
      if (!value) continue;
      if (key==='A2' || key==='D1') payload[key]=Number(value);
      else if (note==='Múltipla escolha') payload[key]=value.split(/\r?\n/).map(item=>item.trim()).filter(Boolean);
      else payload[key]=value;
    }
  }
  const item=candidate(selected);
  const saved=await api(`/answers/${stage}/${selected}`,'PUT',{answers:payload,status,version:item.version});
  item[stage]=saved.answers;
  item.version++;
  item[stage+'_status']=status;
}
function scheduleSave(form) {
  clearTimeout(saveTimer);
  const edit=++answerEdit;
  if (candidate(selected)?.[form.dataset.form+'_status']==='done') return;
  saveTimer=setTimeout(async()=>{
    if (!form.isConnected || busy || !form.checkValidity()) return;
    busy=true;
    const feedback=form.querySelector('[data-autosave]');
    try {
      await saveAnswers(form,'draft');
      if (edit===answerEdit) dirty=false;
      feedback.textContent='Rascunho salvo.';
    } catch (error) {
      feedback.textContent=error.message;
    } finally {
      busy=false;
      if (form.isConnected && edit!==answerEdit) scheduleSave(form);
    }
  },850);
}
window.addEventListener('beforeunload',event=>{
  if (dirty) event.preventDefault();
});
(async()=>{
  try {
    [map,newMap,questions]=await Promise.all(['/mapa.json','/mapa-v2.json','/questionarios.json'].map(async url=>{
      const response=await fetch(url);
      if (!response.ok) throw new Error('Não foi possível carregar os questionários.');
      return response.json();
    }));
    await reload();
  } catch (error) {
    showLogin();
    if (error.message!=='Entre para acessar o sistema.') notify(error.message,true);
  }
})();
