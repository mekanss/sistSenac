const express = require('express');
const helmet = require('helmet');
const ExcelJS = require('exceljs');
const { createHash, randomBytes } = require('node:crypto');
const path = require('node:path');
const { db, hashPassword, verifyPassword } = require('./db');
const { version: questionnaireVersion, riskFor, fieldsFor } = require('./questionnaires');

const app = express();
const api = express.Router();
const dummyPassword = hashPassword(randomBytes(24).toString('hex'));
const sessionHours = 8;
const cookie = { httpOnly: true, sameSite: 'strict', secure: Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production'), path: '/' };
const digest = value => createHash('sha256').update(value).digest('hex');
const tokenFrom = req => req.headers.cookie?.match(/(?:^|;\s*)senac_session=([a-f0-9]{64})(?:;|$)/)?.[1];
const bad = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const clean = (value, max = 4000) => {
  if (typeof value !== 'string' || value.length > max) bad('Verifique o tamanho e o formato dos campos.');
  return value.trim();
};
const integer = (value, min = 1, max = 2147483647) => {
  if (!Number.isInteger(value) || value < min || value > max) bad('Número inválido.');
  return value;
};
const fieldset = (body, keys) => Object.fromEntries(keys.map(key => [key, clean(body[key] ?? '')]));
const initials = name => name.split(/\s+/).map(word => Array.from(word)[0]).join('').toUpperCase();
const statusNames = { pending: 'Pendente', draft: 'Em andamento', done: 'Concluído' };
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone:'America/Sao_Paulo'}).format(new Date());
const queryCandidates = async () => (await db.query('SELECT * FROM candidates ORDER BY ticket')).rows;

app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
app.use('/api', api);
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (['POST','PUT','DELETE'].includes(req.method) && !req.is('application/json')) return res.status(415).json({ error: 'Envie os dados em JSON.' });
  next();
});
api.use(express.json({ limit: '512kb' }));

api.post('/login', async (req, res) => {
  const username = clean(req.body.username ?? '', 128).toLowerCase();
  const password = req.body.password;
  if (typeof password !== 'string' || password.length > 128) bad('Credenciais inválidas.', 401);
  const window = Math.floor(Date.now() / 900000);
  const bucket = window + ':login';
  const attempt = await db.query('INSERT INTO login_attempts VALUES ($1,1) ON CONFLICT (bucket) DO UPDATE SET attempts=login_attempts.attempts+1 RETURNING attempts', [bucket]);
  if (attempt.rows[0].attempts > 40) bad('Muitas tentativas. Aguarde alguns minutos.', 429);
  const { rows: [user] } = await db.query('SELECT * FROM app_users WHERE username=$1', [username]);
  if (!verifyPassword(password, user?.password_hash || dummyPassword) || !user) bad('Credenciais inválidas.', 401);
  const token = randomBytes(32).toString('hex');
  await db.query('DELETE FROM sessions WHERE expires_at <= now() OR token_hash=$1', [tokenFrom(req) ? digest(tokenFrom(req)) : null]);
  await db.query('DELETE FROM login_attempts WHERE bucket < $1', [bucket]);
  await db.query("INSERT INTO sessions VALUES ($1,$2,now()+interval '8 hours')", [digest(token), user.id]);
  res.cookie('senac_session', token, { ...cookie, maxAge: sessionHours * 3600000 }).json({ username });
});
api.use(async (req, res, next) => {
  const token = tokenFrom(req);
  if (!token) bad('Entre para acessar o sistema.', 401);
  const { rows: [user] } = await db.query('SELECT app_users.id, username, role FROM sessions JOIN app_users ON app_users.id=sessions.user_id WHERE token_hash=$1 AND expires_at>now()', [digest(token)]);
  if (!user) bad('Sua sessão expirou. Entre novamente.', 401);
  req.user = user;
  next();
});
api.post('/logout', async (req, res) => {
  await db.query('DELETE FROM sessions WHERE token_hash=$1', [digest(tokenFrom(req))]);
  res.clearCookie('senac_session', cookie).json({});
});
api.use((req,res,next) => {
  if (req.user.role === 'viewer' && !['GET','HEAD'].includes(req.method)) bad('Seu perfil permite apenas consulta.',403);
  if (req.method === 'DELETE' && req.user.role !== 'admin') bad('Apenas administradores podem excluir registros.',403);
  if (['/classes','/class-link','/notes'].includes(req.path) && !['GET','HEAD'].includes(req.method) && req.user.role !== 'admin') bad('Apenas administradores podem editar o acompanhamento.',403);
  next();
});
api.get('/state', async (req, res) => {
  const [candidates, classes, notes] = await Promise.all([
    queryCandidates(), db.query('SELECT * FROM classes ORDER BY code'),
    db.query('SELECT notes.*, username FROM notes JOIN app_users ON app_users.id=notes.user_id ORDER BY created_at DESC')
  ]);
  res.json({ user: req.user.username, role:req.user.role, candidates: candidates.map(row => ({ ...row, risk: riskFor(row) })), classes: classes.rows, notes: notes.rows, today: today() });
});
api.post('/registration', async (req, res) => {
  const body = req.body;
  const ticket = integer(body.ticket, 1, 1000);
  const data = fieldset(body, ['name','shift','documentation','status']);
  data.name = clean(data.name, 80);
  if (!data.name || !['Manhã (9h às 13h)','Noite (19h às 22h)'].includes(data.shift) ||
      !['Aguardando documentação','Documentação completa','Documentação pendente','Cadastro cancelado'].includes(data.status)) bad('Preencha nome, horário e situação do cadastro.');
  data.initials = initials(data.name);
  const result = body.id == null
    ? await db.query('INSERT INTO candidates (ticket,registration,created_at,created_by,updated_at,updated_by) VALUES ($1,$2,now(),$3,now(),$3) RETURNING id', [ticket,data,req.user.id])
    : await db.query('UPDATE candidates SET ticket=$1,registration=$2,version=version+1,updated_at=now(),updated_by=$5 WHERE id=$3 AND version=$4 RETURNING id', [ticket,data,integer(body.id),integer(body.version),req.user.id]);
  if (!result.rowCount) bad('O cadastro mudou. Recarregue a página e tente novamente.', 409);
  res.json(result.rows[0]);
});
api.delete('/registration/:id', async (req, res) => {
  const result = await db.query('DELETE FROM candidates WHERE id=$1 AND ticket=$2 AND version=$3 RETURNING id',
    [integer(Number(req.params.id)),integer(req.body.ticket,1,1000),integer(req.body.version)]);
  if (!result.rowCount) bad('Confira a senha ou recarregue os registros.', 409);
  res.json({});
});
api.put('/answers/:stage/:id', async (req, res) => {
  const stage = req.params.stage;
  if (!['form','interview'].includes(stage)) bad('Etapa inválida.');
  const { answers, status, version } = req.body;
  if (!['draft','done'].includes(status) || !answers || typeof answers !== 'object') bad('Respostas inválidas.');
  const id = integer(Number(req.params.id));
  const revision = integer(version);
  const { rows: [candidate] } = await db.query('SELECT * FROM candidates WHERE id=$1 AND version=$2',[id,revision]);
  if (!candidate || candidate.registration.status === 'Cadastro cancelado') bad('Cadastro indisponível. Atualize os registros.',409);
  const schemaVersion = questionnaireVersion(candidate[stage]);
  const data = schemaVersion === 2 ? { _version:2 } : {};
  for (const [key, field] of fieldsFor(stage,schemaVersion)) {
    const { type, label, options, required } = field;
    const value = type === 'user' ? req.user.username : type === 'name' ? candidate.registration.name : answers[key];
    if (value == null || value === '' || (Array.isArray(value) && !value.length)) {
      if (required && status === 'done') bad('Preencha: '+label);
      continue;
    }
    if (type === 'multi' || type === 'legacy-list') {
      if (!Array.isArray(value) || value.length > 30) bad('Lista inválida: '+label);
      data[key] = [...new Set(value.map(item => clean(item,200)).filter(Boolean))];
      if (options && data[key].some(item => !options.includes(item))) bad('Alternativa inválida: '+label);
      if (key === 'M2-2' && options && data[key].length > 1 && data[key].includes(options.at(-1))) bad('Selecione as atividades ou a opção “Nenhuma dessas atividades”.');
    } else if (type === 'scale' || type === 'integer' || type === 'legacy-age') {
      data[key] = integer(value, type === 'integer' ? 14 : 0, type === 'scale' ? 10 : type === 'integer' ? 99 : 120);
    } else {
      data[key] = clean(value);
      if (required && !data[key] && status === 'done') bad('Preencha: '+label);
      if (options && !options.includes(data[key])) bad('Alternativa inválida: '+label);
      if (type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(data[key]) ||
          !Number.isFinite(Date.parse(data[key])) || new Date(data[key]).toISOString().slice(0,10) !== data[key])) bad('Data inválida: '+label);
    }
  }
  if (schemaVersion === 1 && stage === 'form' && status === 'done' && data.A2 == null) bad('Informe a idade antes de concluir o formulário.');
  if (schemaVersion === 2 && stage === 'interview') {
    data.decision = clean(answers.decision ?? '');
    if ((data.decision || status === 'done') && !['Mantida a matrícula','Mantida com acompanhamento','Orientado a outro curso','Em análise','Desistência'].includes(data.decision)) bad('Registre a decisão da entrevista.');
    data.availability = clean(answers.availability ?? '');
    if (data.availability && !['Confirmado','Corrigido','Não se aplica'].includes(data.availability)) bad('Confirmação de disponibilidade inválida.');
    data.availabilityNotes = clean(answers.availabilityNotes ?? '');
    data.reviewedPoints = answers.reviewedPoints ?? [];
    if (!Array.isArray(data.reviewedPoints) || data.reviewedPoints.some(key => !riskFor(candidate).factors.some(factor => factor.stage === 'form' && factor.key === key))) bad('Atualize os pontos de atenção do formulário.');
  }
  if (schemaVersion === 2) {
    const dateField = stage === 'form' ? 'A4' : 'M2-46';
    data[dateField] ??= today();
  }
  if (status === 'done') data._completedAt = candidate[stage]._completedAt || new Date().toISOString();
  const result = await db.query(
    stage === 'form'
      ? "UPDATE candidates SET form=$1,form_status=$2,version=version+1,updated_at=now(),updated_by=$5 WHERE id=$3 AND version=$4 AND registration->>'status' <> 'Cadastro cancelado' AND ($2='done' OR interview_status='pending')"
      : "UPDATE candidates SET interview=$1,interview_status=$2,version=version+1,updated_at=now(),updated_by=$5 WHERE id=$3 AND version=$4 AND form_status='done' AND registration->>'status' <> 'Cadastro cancelado'",
    [data,status,id,revision,req.user.id]
  );
  if (!result.rowCount) bad('Recarregue o cadastro e confira se a etapa anterior está concluída.', 409);
  res.json({ answers:data });
});
api.post('/classes', async (req, res) => {
  const { id, version } = req.body;
  const data = fieldset(req.body,['code','course','shift','period','teachers','responsible','date']);
  if (!data.code || !data.course || data.code.length > 80) bad('Informe código e curso.');
  const result = id == null
    ? await db.query('INSERT INTO classes (code,data) VALUES ($1,$2) RETURNING id', [data.code,data])
    : await db.query('UPDATE classes SET code=$1,data=$2,version=version+1 WHERE id=$3 AND version=$4 RETURNING id', [data.code,data,integer(id),integer(version)]);
  if (!result.rowCount) bad('A turma mudou. Atualize os registros.', 409);
  res.json(result.rows[0]);
});
api.put('/class-link', async (req, res) => {
  const { id, classId, frequency, version } = req.body;
  const tracking = fieldset(req.body,['studentStatus','studentNotes']);
  if (tracking.studentStatus && !['Cursando','Aprovado','Reprovado por frequência','Reprovado por competência','Evadido','Transferido','Trancado'].includes(tracking.studentStatus)) bad('Situação acadêmica inválida.');
  const marks = req.body.marks ?? {};
  if (typeof marks !== 'object' || marks === null || Array.isArray(marks) ||
      Object.entries(marks).some(([key,value]) => !/^(?:[1-9]|1[0-8])$/.test(key) || !['A','PA','NA','D','ND',''].includes(value))) bad('Menção inválida.');
  tracking.marks = marks;
  if (frequency !== null && (!Number.isFinite(frequency) || frequency < 0 || frequency > 100)) bad('A frequência deve estar entre 0 e 100.');
  const result = await db.query('UPDATE candidates SET class_id=$1,frequency=$2,version=version+1,tracking=$5,updated_at=now(),updated_by=$6 WHERE id=$3 AND version=$4 AND (class_id IS NULL OR class_id=$1 OR NOT EXISTS (SELECT 1 FROM notes WHERE candidate_id=$3))',
    [integer(classId),frequency,integer(id),integer(version),tracking,req.user.id]);
  if (!result.rowCount) bad('Confira o vínculo e atualize os registros. Alunos com anotações devem permanecer na turma original.',409);
  res.json({});
});
const noteFields = {
  perception: ['general','profile','strengths','attention','support','work'],
  diary: ['general','strategies'],
  individual: ['general','progress','difficulties','minutes','skills']
};
api.post('/notes', async (req,res) => {
  const { kind, classId, candidateId } = req.body;
  if (!Object.hasOwn(noteFields, kind)) bad('Tipo de registro inválido.');
  const data = fieldset(req.body,noteFields[kind]);
  if (!Object.values(data).some(Boolean)) bad('Preencha ao menos um campo.');
  const result = await db.query('INSERT INTO notes (candidate_id,class_id,kind,data,user_id) SELECT id,class_id,$3,$4,$5 FROM candidates WHERE id=$1 AND class_id=$2 FOR UPDATE',
    [integer(candidateId),integer(classId),kind,data,req.user.id]);
  if (!result.rowCount) bad('Selecione um aluno vinculado à turma.');
  res.json({});
});
api.get('/export.xlsx', async (req,res) => {
  const classes = (await db.query('SELECT id,code FROM classes')).rows;
  const rows = (await queryCandidates()).filter(row =>
    (!req.query.shift || row.registration.shift === req.query.shift) &&
    (!req.query.classId || String(row.class_id) === req.query.classId) &&
    (!req.query.status || row.registration.status === req.query.status));
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Cadastros', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = ['Senha','Iniciais','Turma','Horário','Situação','Formulário','Entrevista','Frequência (%)'].map((header, index) => ({header,width:index < 3 ? 15 : 27}));
  rows.forEach(row => sheet.addRow([row.ticket,row.registration.initials,classes.find(item => item.id === row.class_id)?.code || '',
    row.registration.shift,row.registration.status,row.form_status === 'pending' ? 'Não iniciado' : statusNames[row.form_status],statusNames[row.interview_status],row.frequency == null ? null : Number(row.frequency)]));
  sheet.getRow(1).font = { bold:true };
  sheet.autoFilter = 'A1:H1';
  const buffer = await workbook.xlsx.writeBuffer();
  res.attachment('entrevistas-senac.xlsx').send(Buffer.from(buffer));
});
api.use((req,res) => res.status(404).json({error:'Operação não encontrada.'}));
app.use('/api',(error,req,res,next) => {
  if (error.code === '23505') return res.status(409).json({error:'Já existe um registro com essa senha ou código.'});
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({error:error.type ? 'Requisição inválida.' : error.message});
  console.error('Falha da API',error.code || error.name);
  res.status(500).json({error:'Não foi possível acessar os dados. Tente novamente.'});
});
app.get('/', (req,res) => res.sendFile(path.join(__dirname,'public','index.html')));
if (!process.env.VERCEL && require.main === module) {
  app.use(express.static(path.join(__dirname,'public')));
  app.listen(process.env.PORT || 3000, () => console.log('Sistema iniciado.'));
}
module.exports = app;
