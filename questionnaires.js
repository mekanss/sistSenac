const legacyMap = require('./public/mapa.json');
const questions = require('./public/questionarios.json');

function version(answers) {
  return answers._version === 2 || Object.keys(answers).length === 0 ? 2 : 1;
}

const riskRules = [
  { stage:'form', key:'E7', option:0, points:25, dimension:'Metodologia e regras', reason:'Escolhe desrespeitar o limite quando discorda da regra' },
  { stage:'interview', key:'M2-40', option:2, points:40, dimension:'Motivação e expectativa', reason:'Considera o curso inadequado ao próprio perfil' },
  { stage:'interview', key:'M2-38', option:0, points:30, dimension:'Ciência das exigências', reason:'Confirma que repensa a matrícula' }
];

function riskFor(candidate) {
  const factors = riskRules.filter(rule => {
    const answers = candidate[rule.stage];
    return answers._version === 2 && answers[rule.key] === questions[rule.key].options[rule.option];
  }).map(({ stage, key, points, dimension, reason }) => ({ stage, key, points, dimension, reason }));
  return { factors, points: factors.reduce((sum, rule) => sum + rule.points, 0) };
}

function fieldsFor(stage, revision) {
  if (revision === 2) return Object.entries(questions).filter(([key]) => key.startsWith('M2-') === (stage === 'interview'));
  return legacyMap.filter(([, ,key]) => key !== '—' && key !== 'numero_senha' && !key.startsWith('Candidato') &&
    key.startsWith('M2-') === (stage === 'interview')).map(([,label,key,note]) =>
      [key,{ label, type: note === 'Múltipla escolha' ? 'legacy-list' : key === 'A2' ? 'legacy-age' : key === 'D1' ? 'scale' : 'text' }]);
}

module.exports = { version, riskFor, fieldsFor };
