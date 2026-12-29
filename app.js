/* Painel fiscal: cálculos e telas. Os dados vêm de sinc.js e de nuvem.js (Claude) ou celular.js (iPhone e site). */
'use strict';
const ANOS = ['2026', '2027', '2028'];
const MESES = ['01','02','03','04','05','06','07','08','09','10','11','12'];
const NOMES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const TOP = 1e15;

function tabelaOficial2026() {
  return [
    { ate: 29145.60, aliq: 0, ded: 0 },
    { ate: 33919.80, aliq: 0.075, ded: 2185.92 },
    { ate: 45012.60, aliq: 0.15, ded: 4729.91 },
    { ate: 55976.16, aliq: 0.225, ded: 8105.85 },
    { ate: TOP, aliq: 0.275, ded: 10904.66 }
  ];
}
function reducaoOficial() { return { ateIsento: 60000, maxRed: 2694.15, a: 8429.73, b: 0.095575, fim: 88200 }; }

// 5% de R$ 1.743 (Decreto 13.219/2026) + R$ 5 de ISS + R$ 1 de CBS/IBS (LC 214/2025)
// O R$ 1 de CBS/IBS só é cobrado a partir de março de 2027: janeiro e fevereiro ficam em R$ 92,15.
const DAS_2027 = 93.15, DAS_2027_STATUS = 'oficial · R$ 92,15 em jan e fev', DAS_2027_INI = { ate: 2, valor: 92.15 };
// Valores que a versão antiga usava por padrão; só eles são trocados ao restaurar um backup.
function atualizarRegras(s) {
  const a = s.params['2027'], b = s.params['2028'], d = defaultParams(), mud = [];
  if (a.das === 92.05 || a.das === 92.15) { a.das = d['2027'].das; a.dasStatus = d['2027'].dasStatus; mud.push('DAS 2027'); }
  if (b.das === 97) { b.das = d['2028'].das; b.dasStatus = d['2028'].dasStatus; mud.push('DAS 2028'); }
  return mud;
}

function defaultParams() {
  return {
    '2026': { limite: 81000, limiteStatus: 'oficial (LC 123/2006)', das: 86.05, dasStatus: 'oficial', excesso: 0.0461, isencao: 0.32, simplPct: 0.20, simplCap: 17640, tabela: tabelaOficial2026(), red: reducaoOficial(), irpfStatus: 'Tabela oficial do exercício 2027' },
    '2027': { limite: 110000, limiteStatus: 'LC 238/2026', das: DAS_2027, dasStatus: DAS_2027_STATUS, dasIni: DAS_2027_INI, excesso: 0.0461, isencao: 0.32, simplPct: 0.20, simplCap: 17640, tabela: tabelaOficial2026(), red: reducaoOficial(), irpfStatus: 'Projeção: tabela do ano anterior' },
    '2028': { limite: 140000, limiteStatus: 'LC 238/2026 (condicionado ao orçamento)', das: 98.00, dasStatus: 'projeção (com R$ 1 de CBS/IBS)', excesso: 0.0461, isencao: 0.32, simplPct: 0.20, simplCap: 17640, tabela: tabelaOficial2026(), red: reducaoOficial(), irpfStatus: 'Projeção: tabela do ano anterior' }
  };
}

function defaultAno() {
  return { meses: {}, retiradas: [], esperada: 0, irpf: { modo: 'auto', manual: 0, outros: 0, ded: 0, desp: 0 } };
}

function defaultState() {
  const s = { version: 2, lastBackup: null, nome: '', sub: '', ptax: 5.44, anoAtivo: '2026', params: defaultParams(), anos: {}, despesas: [], prazosFeitos: {} };
  ANOS.forEach(y => s.anos[y] = defaultAno());
  return s;
}

function migrarV1() { throw new Error('Esta cópia é de uma versão antiga. Restaure pelo painel no Claude.'); }

function normalizar(s) {
  const d = defaultParams();
  s.params = s.params || {};
  ANOS.forEach(y => {
    s.params[y] = Object.assign({}, d[y], s.params[y] || {});
    if (!s.anos[y]) s.anos[y] = defaultAno();
    const a = s.anos[y];
    a.meses = a.meses || {}; a.retiradas = a.retiradas || [];
    a.irpf = Object.assign({ modo: 'auto', manual: 0, outros: 0, ded: 0, desp: 0 }, a.irpf || {});
  });
  s.despesas = s.despesas || [];
  s.prazosFeitos = s.prazosFeitos || {};
  if (!ANOS.includes(s.anoAtivo)) s.anoAtivo = '2026';
  if (!s.ptax) s.ptax = 5.44;
  return s;
}

let state = null;
let chart = null;
let abaAtual = 'overview';

// ---------- dados: um documento por item (config/ano-2026, meses/2026-01, retiradas/<id>, despesas/<id>, prazos/<id>) ----------
let pronto = false, renderAdiado = false;
function achatar(s) {
  const o = new Map();
  o.set('config/geral', { version: 2, lastBackup: s.lastBackup || null, ptax: s.ptax, nome: s.nome || '', sub: s.sub || '' });
  ANOS.forEach(y => {
    const a = s.anos[y];
    o.set('config/ano-' + y, { params: s.params[y], esperada: a.esperada || 0, irpf: a.irpf });
    Object.keys(a.meses).forEach(m => o.set('meses/' + y + '-' + m, a.meses[m]));
    a.retiradas.forEach(r => o.set('retiradas/' + r.id, Object.assign({ ano: y }, r)));
  });
  s.despesas.forEach(d => o.set('despesas/' + d.id, d));
  Object.keys(s.prazosFeitos).forEach(id => o.set('prazos/' + id, { feito: !!s.prazosFeitos[id] }));
  return o;
}
function montar(v) {
  const s = { version: 2, lastBackup: null, nome: '', sub: '', ptax: 0, anoAtivo: anoLembrado(), params: {}, anos: {}, despesas: [], prazosFeitos: {} };
  ANOS.forEach(y => s.anos[y] = defaultAno());
  v.forEach((bruto, p) => {
    const i = p.indexOf('/'), c = p.slice(0, i), id = p.slice(i + 1), d = Sinc.copia(bruto);
    if (c === 'config' && id === 'geral') { s.lastBackup = d.lastBackup || null; s.ptax = d.ptax; s.nome = d.nome || ''; s.sub = d.sub || ''; }
    else if (c === 'config' && id.startsWith('ano-')) { const y = id.slice(4); if (s.anos[y]) { s.params[y] = d.params; s.anos[y].esperada = d.esperada || 0; s.anos[y].irpf = d.irpf; } }
    else if (c === 'meses') { const y = id.slice(0, 4); if (s.anos[y]) s.anos[y].meses[id.slice(5)] = d; }
    else if (c === 'retiradas') { const y = d.ano; delete d.ano; if (s.anos[y]) s.anos[y].retiradas.push(d); }
    else if (c === 'despesas') s.despesas.push(d);
    else if (c === 'prazos') s.prazosFeitos[id] = !!d.feito;
  });
  ANOS.forEach(y => s.anos[y].retiradas.sort((a, b) => a.id - b.id));
  s.despesas.sort((a, b) => a.id - b.id);
  return normalizar(s);
}
function bancoVazio() { return pronto && !ANOS.some(y => Object.keys(A(y).meses).length || A(y).retiradas.length) && !state.despesas.length; }

// O ano aberto na tela é preferência de cada aparelho, não um dado fiscal.
function anoLembrado() { try { return localStorage.getItem('painel-fiscal:ano') || '2026'; } catch (e) { return '2026'; } }
function lembrarAno(y) { try { localStorage.setItem('painel-fiscal:ano', y); } catch (e) {} }

// Compara a tela com o que já está guardado e grava só o que mudou.
let visto = null; // última versão que esta tela recebeu ou gravou
function save() {
  if (!pronto) return;
  const agora = achatar(state), mud = [];
  agora.forEach((d, p) => { if (!visto.has(p) || Sinc.canon(visto.get(p)) !== Sinc.canon(d)) { Sinc.muda(p, d); mud.push(p); } });
  visto.forEach((d, p) => { if (!agora.has(p)) { Sinc.muda(p, null); mud.push(p); } });
  if (!mud.length) return;
  visto = achatar(Sinc.copia(state)); Arm.grava(mud);
}
function chegou(primeira) {
  clearTimeout(onIRPFInput.t); if (pronto && state) save();
  const ano = state ? state.anoAtivo : anoLembrado();
  state = montar(Sinc.visao()); state.anoAtivo = ANOS.includes(ano) ? ano : '2026'; visto = achatar(Sinc.copia(state));
  if (!pronto) { pronto = true; document.body.classList.remove('carregando'); primeira = true; }
  const f = document.activeElement; // não redesenha enquanto a pessoa digita
  if (!primeira && f && /^(INPUT|SELECT)$/.test(f.tagName) && f.type !== 'checkbox') { renderAdiado = true; return; }
  renderAll();
}
document.addEventListener('focusout', () => { if (renderAdiado) setTimeout(() => { if (renderAdiado) { renderAdiado = false; renderAll(); } }, 150); });
function mostraEstado(txt) { const [a, b] = txt ? [txt, true] : Arm.texto(), e = $('syncStatus'); e.textContent = a; e.className = 'sync' + (b ? ' warn' : ''); }

function janela(titulo, corpo, botoes) {
  const v = document.createElement('div'); v.className = 'veu';
  v.innerHTML = '<div class="card" role="dialog" aria-modal="true"><div class="section-title">' + titulo + '</div>' + corpo + '<div class="fim">' + botoes + '</div></div>';
  v.addEventListener('click', e => { if (e.target === v || e.target.closest('[data-n]')) v.remove(); });
  document.body.appendChild(v); (v.querySelector('.fim button') || v).focus(); return v;
}
function confirmarBackup(acao) {
  const v = janela('Substituir os dados atuais?', '<p class="small muted" style="margin:8px 0 0">O arquivo escolhido vai substituir tudo o que está no painel, em todos os aparelhos.</p>', '<button class="btn" data-n>Cancelar</button><button class="btn btn-primary" data-s>Substituir</button>');
  v.querySelector('[data-s]').onclick = () => { v.remove(); acao(); };
}

// ---------- utilidades ----------
const $ = id => document.getElementById(id);
function num(v) { const n = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(n) ? 0 : n; }
function fmt(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmt0(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 }); }
function usd(v) { return 'US$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function pct(v, d = 1) { return (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%'; }
function pad(n) { return String(n).padStart(2, '0'); }
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function hojeISO() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

function toast(msg, type) {
  const el = document.createElement('div');
  el.textContent = msg; el.className = 'toast'; el.setAttribute('role', 'status');
  const bg = type === 'error' ? '#EF4444' : type === 'success' ? '#10B981' : '#1a1a1a';
  el.style.cssText = 'position:fixed;bottom:20px;right:20px;padding:12px 18px;border-radius:8px;background:' + bg + ';color:white;font-size:13px;z-index:9999;box-shadow:0 4px 12px rgba(0,0,0,0.15);opacity:0;transition:opacity 0.2s;max-width:360px;';
  document.body.appendChild(el);
  requestAnimationFrame(() => el.style.opacity = '1');
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 200); }, 3000);
}
const _conf = {};
function confirmClick(key, msg, action) {
  if (_conf[key]) { clearTimeout(_conf[key]); delete _conf[key]; action(); return; }
  toast(msg + ' Clique de novo para confirmar.');
  _conf[key] = setTimeout(() => delete _conf[key], 4000);
}

// ---------- cálculos ----------
const Y = () => state.anoAtivo;
const P = y => state.params[y];
const A = y => state.anos[y];

function totalMes(y, m) { const x = A(y).meses[m]; return x ? (x.valor || 0) + (x.outros || 0) : 0; }
function acumulado(y) { return MESES.reduce((s, m) => s + totalMes(y, m), 0); }
function ultimoMes(y) { let u = 0; MESES.forEach((m, i) => { if (A(y).meses[m]) u = i + 1; }); return u; }
function mediaMensal(y) { const u = ultimoMes(y); return u ? acumulado(y) / u : 0; }
function ritmoFuturo(y) { return A(y).esperada > 0 ? A(y).esperada : mediaMensal(y); }
function projecao(y) { const u = ultimoMes(y); return acumulado(y) + ritmoFuturo(y) * (12 - u); }
function retiradasTotal(y) { return A(y).retiradas.reduce((s, r) => s + (r.valor || 0), 0); }

function zona(y, receita) {
  const L = P(y).limite;
  if (receita <= L) return { id: 'ok', label: 'Dentro do limite', cls: 'ok', excesso: 0, impExc: 0 };
  if (receita <= L * 1.2) { const e = receita - L; return { id: 'tol', label: 'Tolerância de 20%', cls: 'warn', excesso: e, impExc: e * P(y).excesso }; }
  return { id: 'retro', label: 'Desenquadramento retroativo', cls: 'danger', excesso: receita - L, impExc: null };
}

function impostoTabela(y, base) {
  for (const f of P(y).tabela) if (base <= f.ate) return Math.max(0, base * f.aliq - f.ded);
  return 0;
}
function faixas(y, base) {
  let ant = 0; const out = [];
  P(y).tabela.forEach(f => {
    const b = Math.max(0, Math.min(base, f.ate) - ant);
    out.push({ ate: f.ate, aliq: f.aliq, base: b, imp: b * f.aliq });
    ant = f.ate;
  });
  return out;
}
function reducao(y, T, imp) {
  const r = P(y).red;
  if (T <= r.ateIsento) return Math.min(imp, r.maxRed);
  if (T < r.fim) return Math.min(imp, Math.max(0, r.a - r.b * T));
  return 0;
}
function calcIRPF(y, receita, dist, outros, ded) {
  const p = P(y);
  const isento = Math.min(dist, receita * p.isencao);
  const tribMEI = Math.max(0, dist - isento);
  const T = tribMEI + (outros || 0);
  const descS = Math.min(T * p.simplPct, p.simplCap);
  const baseS = Math.max(0, T - descS);
  const impS = impostoTabela(y, baseS);
  const redS = reducao(y, T, impS);
  const baseC = Math.max(0, T - (ded || 0));
  const impC = impostoTabela(y, baseC);
  const redC = reducao(y, T, impC);
  const S = { desc: descS, base: baseS, imp: impS, red: redS, final: impS - redS };
  const C = { desc: ded || 0, base: baseC, imp: impC, red: redC, final: impC - redC };
  const melhor = C.final < S.final ? 'completo' : 'simplificado';
  return { isento, tribMEI, T, S, C, melhor, final: Math.min(S.final, C.final) };
}
// DAS e despesas do negócio pagos pelo MEI não são retirada
function despesasAno(y) { return state.despesas.filter(d => (d.data || '').startsWith(y)).reduce((s, d) => s + (d.valor || 0), 0); }
function custosFuturos(y) { return dasSoma(y, ultimoMes(y) + 1, 12) + (A(y).irpf.desp || 0) * (12 - ultimoMes(y)); }
function dasMes(y, m) { const p = P(y), i = p.dasIni; return i && m <= i.ate ? i.valor : p.das; }
function dasSoma(y, de, ate) { let t = 0; for (let m = de; m <= ate; m++) t += dasMes(y, m); return Math.round(t * 100) / 100; }
function dasAno(y) { return dasSoma(y, 1, 12); }
function distAno(y) {
  const a = A(y), proj = projecao(y);
  if (a.irpf.modo === 'manual') return a.irpf.manual || 0;
  if (a.irpf.modo === 'retiradas') return retiradasTotal(y) + Math.max(0, proj - acumulado(y) - custosFuturos(y));
  return Math.max(0, proj - dasSoma(y, 1, ultimoMes(y)) - despesasAno(y) - custosFuturos(y));
}
function irpfAno(y) { const a = A(y); return calcIRPF(y, projecao(y), distAno(y), a.irpf.outros, a.irpf.ded); }

// ---------- prazos ----------
function prazosAno(y) {
  const n = +y, p = P(y), lista = [];
  for (let m = 1; m <= 12; m++) {
    lista.push({ id: 'nf-' + y + '-' + m, nome: 'Emitir NF de ' + NOMES[m - 1] + '/' + y, desc: 'Emissor Nacional · ' + (A(y).meses[pad(m)] ? fmt(totalMes(y, pad(m))) : 'valor do mês'), data: new Date(n, m, 5) });
    lista.push({ id: 'das-' + y + '-' + m, nome: 'DAS MEI ' + NOMES[m - 1] + '/' + y, desc: fmt(dasMes(y, m)) + (String(p.dasStatus).startsWith('oficial') ? '' : ' (projeção)'), data: new Date(n, m, 20) });
  }
  lista.push({ id: 'dasn-' + (n + 1), nome: 'DASN-SIMEI ' + (n + 1), desc: 'Declarar receita de ' + y + ': ' + fmt(acumulado(y)), data: new Date(n + 1, 4, 31) });
  lista.push({ id: 'dirpf-abertura-' + (n + 1), nome: 'DIRPF ' + (n + 1) + ' — abertura (estimada)', desc: 'Baixar pré-preenchida e informes', data: new Date(n + 1, 2, 15) });
  lista.push({ id: 'dirpf-' + (n + 1), nome: 'DIRPF ' + (n + 1) + ' — prazo final (estimado)', desc: 'Imposto projetado: ' + fmt(irpfAno(y).final), data: new Date(n + 1, 4, 31) });
  return lista.sort((a, b) => a.data - b.data);
}
function hoje0() { const h = new Date(); h.setHours(0, 0, 0, 0); return h; }
function diasAte(d) { return Math.round((d - hoje0()) / 86400000); }
function proximoPrazo() {
  let todos = [];
  ANOS.forEach(y => todos = todos.concat(prazosAno(y)));
  return todos.filter(p => !state.prazosFeitos[p.id] && p.data >= hoje0()).sort((a, b) => a.data - b.data)[0] || null;
}
function atrasados() {
  let todos = [];
  ANOS.forEach(y => todos = todos.concat(prazosAno(y)));
  return todos.filter(p => !state.prazosFeitos[p.id] && p.data < hoje0());
}

// ---------- render: cabeçalho ----------
function renderHeader() {
  $('yearSwitch').innerHTML = ANOS.map(y => '<button class="' + (y === Y() ? 'active' : '') + '" data-c="setAno:' + y + '">' + y + '</button>').join('');
  $('ptaxInput').value = Number(state.ptax).toFixed(4);
  const y = Y(), p = P(y);
  const msg = {
    '2026': 'Ano-calendário 2026 · teto MEI de R$ 81.000 (o teto de R$ 110 mil só vale a partir de 01/01/2027) · IRPF 2027 calculado com a tabela oficial e a redução da Lei 15.270/2025.',
    '2027': 'Ano-calendário 2027 · teto MEI de R$ 110.000 (LC 238/2026) · DAS de ' + fmt(dasMes('2027', 1)) + ' em jan e fev e ' + fmt(p.das) + ' de março em diante · IRPF 2028 projetado com a tabela vigente.',
    '2028': 'Ano-calendário 2028 · teto MEI de R$ 140.000 (LC 238/2026, condicionado à lei orçamentária) · valores de DAS e IRPF são projeções.'
  };
  $('yearNotice').textContent = msg[y];
  $('titulo').textContent = 'Painel Fiscal' + (state.nome ? ' — ' + state.nome : ''); $('sub').textContent = state.sub || 'MEI · Pessoa Física';
}

// ---------- render: visão geral ----------
function renderOverview() {
  const y = Y(), p = P(y), acc = acumulado(y), proj = projecao(y), L = p.limite, u = ultimoMes(y);
  const z = zona(y, proj), ir = irpfAno(y);
  $('kAcum').textContent = fmt0(acc);
  $('kAcumHint').textContent = pct(acc / L) + ' do limite · ' + u + (u === 1 ? ' mês lançado' : ' meses lançados');
  $('kProj').textContent = fmt0(proj);
  $('kProjHint').innerHTML = '<span class="tag ' + z.cls + '">' + z.label + '</span>';
  $('kIrpfTitle').textContent = 'IRPF ' + (+y + 1) + ' projetado';
  $('kIrpf').textContent = fmt(ir.final);
  $('kIrpfHint').textContent = 'modelo ' + ir.melhor + ' · redução Lei 15.270: ' + fmt(ir.melhor === 'completo' ? ir.C.red : ir.S.red);
  const pr = proximoPrazo();
  $('kPrazo').textContent = pr ? pr.nome : '–';
  $('kPrazoHint').textContent = pr ? (diasAte(pr.data) === 0 ? 'hoje' : 'em ' + diasAte(pr.data) + ' dias') + ' · ' + pr.data.toLocaleDateString('pt-BR') : 'tudo em dia';

  const resto = Math.max(0, L - acc), mesesRest = 12 - u;
  $('kRestante').textContent = fmt0(resto);
  $('kRestanteHint').textContent = mesesRest > 0 ? 'média de até ' + fmt0(resto / mesesRest) + '/mês nos ' + mesesRest + ' meses restantes' : 'ano fechado';
  const isMax = proj * p.isencao, rt = retiradasTotal(y);
  $('kIsento').textContent = fmt0(Math.max(0, isMax - rt));
  $('kIsentoHint').textContent = rt > 0 ? 'de ' + fmt0(isMax) + ' no ano · já retirou ' + fmt0(rt) : 'de ' + fmt0(isMax) + ' no ano (registre retiradas)';
  const custo = dasAno(y) + (z.impExc || 0) + ir.final;
  $('kCusto').textContent = fmt0(custo);
  $('kCustoHint').textContent = 'DAS ' + fmt0(dasAno(y)) + (z.impExc ? ' + excesso ' + fmt0(z.impExc) : '') + ' + IRPF ' + fmt0(ir.final) + ' · ' + pct(proj ? custo / proj : 0) + ' da receita';

  const max = L * 1.2;
  $('pLimiteTxt').textContent = fmt0(L) + ' · tolerância até ' + fmt0(max);
  $('pPct').textContent = pct(acc / L) + ' usado';
  const fill = $('pFill');
  fill.style.width = Math.min(100, acc / max * 100) + '%';
  fill.className = 'progress-fill' + (acc > max ? ' danger' : acc > L ? ' warn' : '');
  $('pMarkLim').style.left = (L / max * 100) + '%';
  $('pMarkProj').style.left = Math.min(100, proj / max * 100) + '%';

  let al = '';
  if (bancoVazio()) al += '<div class="alert alert-info"><strong>O painel ainda está sem dados</strong>Lance o primeiro mês em Faturamento ou restaure um arquivo na aba Regras & fontes.</div>';
  const atr = atrasados().filter(p => p.id.indexOf('-' + y + '-') > 0 || p.id.endsWith('-' + (+y + 1)));
  if (z.id === 'retro') al += '<div class="alert alert-danger"><strong>Projeção passa do limite + 20%</strong>Com ' + fmt0(proj) + ' no ano, o desenquadramento seria retroativo a 01/01/' + y + '. Converse com um contador antes de chegar lá.</div>';
  else if (z.id === 'tol') al += '<div class="alert alert-warn"><strong>Projeção dentro da tolerância de 20%</strong>Você continuaria MEI em ' + y + ', pagando DAS complementar de ~' + fmt0(z.impExc) + ' sobre o excesso, e precisaria comunicar o desenquadramento (efeito a partir de 01/01/' + (+y + 1) + ').</div>';
  if (y === '2026' && proj > 81000 && proj <= 110000) al += '<div class="alert alert-info"><strong>Atenção ao ano de transição</strong>Mesmo abaixo de R$ 110 mil, o excesso de 2026 é medido pelo teto de R$ 81 mil.</div>';
  if (atr.length) al += '<div class="alert alert-warn"><strong>' + atr.length + (atr.length === 1 ? ' prazo vencido não marcado' : ' prazos vencidos não marcados') + '</strong>Confira na aba Prazos e marque o que já foi feito.</div>';
  $('overviewAlerts').innerHTML = al;
  if (abaAtual === 'overview') renderChart();
}

function renderChart() {
  const y = Y(), L = P(y).limite;
  $('chartTitle').textContent = 'Faturamento mensal ' + y;
  if (!$('chart')) return;
  const data = MESES.map(m => A(y).meses[m] ? totalMes(y, m) : null);
  let s = 0; const acc = MESES.map((m, i) => { if (!A(y).meses[m]) return null; s += totalMes(y, m); return s; });
  if (typeof Chart === 'undefined') { $('chart').parentElement.innerHTML = '<div class="small muted">Gráfico indisponível agora. O resto do painel funciona normalmente.</div>'; return; }
  if (chart) chart.destroy();
  chart = new Chart($('chart'), {
    data: {
      labels: NOMES,
      datasets: [
        { type: 'bar', label: 'Mês', data, backgroundColor: '#1a1a1a', borderRadius: 4, yAxisID: 'y' },
        { type: 'line', label: 'Acumulado', data: acc, borderColor: '#10B981', backgroundColor: '#10B981', pointRadius: 3, tension: 0.2, yAxisID: 'y2', spanGaps: true },
        { type: 'line', label: 'Limite', data: MESES.map(() => L), borderColor: '#EF4444', borderDash: [5, 5], pointRadius: 0, borderWidth: 1, yAxisID: 'y2' }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: c => c.dataset.label + ': ' + (c.parsed.y == null ? '–' : fmt(c.parsed.y)) } } },
      scales: {
        y: { beginAtZero: true, position: 'left', ticks: { callback: v => fmt0(v), font: { size: 11 } }, grid: { color: '#f0f0f0' } },
        y2: { beginAtZero: true, position: 'right', suggestedMax: L * 1.05, ticks: { callback: v => fmt0(v), font: { size: 11 } }, grid: { display: false } },
        x: { grid: { display: false } }
      }
    }
  });
}

// ---------- render: faturamento ----------
function renderFaturamento() {
  const y = Y(), a = A(y);
  $('fatTitle').textContent = 'Meses de ' + y;
  if ($('fMes').options.length !== 12) $('fMes').innerHTML = MESES.map((m, i) => '<option value="' + m + '">' + NOMES[i] + '/' + y + '</option>').join('');
  else MESES.forEach((m, i) => $('fMes').options[i].textContent = NOMES[i] + '/' + y);
  $('fEsperada').value = a.esperada || '';
  let tot = 0, totUsd = 0, h = '<table><thead><tr><th>Mês</th><th class="num">Recebido (R$)</th><th class="num">PTAX</th><th class="num">Valor p/ NF (USD)</th><th class="num">Outras</th><th class="num">Total</th><th>NF</th><th>DAS</th><th></th></tr></thead><tbody>';
  MESES.forEach((m, i) => {
    const x = a.meses[m];
    const dasId = 'das-' + y + '-' + (i + 1);
    if (!x) {
      h += '<tr class="muted"><td>' + NOMES[i] + '/' + y.slice(2) + '</td><td class="num">–</td><td></td><td></td><td></td><td></td><td></td><td></td><td><button class="btn btn-sm" data-c="editarMes:' + m + '">lançar</button></td></tr>';
      return;
    }
    const ptx = x.ptax || state.ptax, us = (x.valor || 0) / ptx, t = totalMes(y, m);
    tot += t; totUsd += us;
    h += '<tr><td><b>' + NOMES[i] + '/' + y.slice(2) + '</b>' + (x.obs ? '<div class="small muted">' + esc(x.obs) + '</div>' : '') + '</td>' +
      '<td class="num">' + fmt(x.valor) + '</td>' +
      '<td class="num">' + (x.ptax ? Number(x.ptax).toFixed(4) : '<span class="muted">' + Number(state.ptax).toFixed(4) + '*</span>') + '</td>' +
      '<td class="num">' + usd(us) + '</td>' +
      '<td class="num' + (x.outros ? '' : ' vazio') + '">' + (x.outros ? fmt(x.outros) : '–') + '</td>' +
      '<td class="num"><b>' + fmt(t) + '</b></td>' +
      '<td><span class="tag click ' + (x.nf === 'sim' ? 'ok' : 'warn') + '" data-c="toggleNF:' + m + '">' + (x.nf === 'sim' ? 'emitida' + (x.nfNum ? ' #' + esc(x.nfNum) : '') : 'pendente') + '</span></td>' +
      '<td><input type="checkbox" ' + (state.prazosFeitos[dasId] ? 'checked' : '') + ' data-m="togglePrazo:' + dasId + '" title="DAS pago"></td>' +
      '<td style="white-space:nowrap"><button class="btn btn-sm" data-c="editarMes:' + m + '">editar</button> <button class="btn btn-sm btn-ghost" data-c="removerMes:' + m + '">×</button></td></tr>';
  });
  h += '</tbody><tfoot><tr><td>Total</td><td colspan="2"></td><td class="num">' + usd(totUsd) + '</td><td></td><td class="num">' + fmt(tot) + '</td><td colspan="3"></td></tr></tfoot></table>';
  h += '<div class="small muted" style="margin-top:8px;">* sem PTAX própria: usa a cotação padrão do topo. Clique na etiqueta da NF para alternar emitida/pendente; a caixa da coluna DAS marca o pagamento do mês.</div>';
  $('fatTable').innerHTML = h;
  previewMes();
}
function editarMes(m) {
  if (abaAtual !== 'faturamento') showTab('faturamento');
  const x = A(Y()).meses[m];
  $('fMes').value = m;
  $('fMoeda').value = x ? x.moeda : 'BRL';
  $('fValor').value = x ? (x.moeda === 'USD' ? x.valorOrig : x.valor) : '';
  $('fPtax').value = x && x.ptax ? x.ptax : '';
  $('fOutros').value = x && x.outros ? x.outros : '';
  $('fNf').value = x ? x.nf : 'nao';
  $('fNfNum').value = x ? x.nfNum || '' : '';
  $('fObs').value = x ? x.obs || '' : '';
  previewMes();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function previewMes() {
  const v = num($('fValor').value), ptx = num($('fPtax').value) || state.ptax;
  if (!v) { $('fPreview').textContent = 'Informe o valor para ver a conversão.'; return; }
  if ($('fMoeda').value === 'USD') $('fPreview').textContent = 'Equivale a ' + fmt(v * ptx) + ' (PTAX ' + ptx.toFixed(4) + ')';
  else $('fPreview').textContent = 'Valor p/ NF: ' + usd(v / ptx) + ' (PTAX ' + ptx.toFixed(4) + ')';
}
function salvarMes() {
  const m = $('fMes').value, moeda = $('fMoeda').value, v = num($('fValor').value), ptx = num($('fPtax').value) || null;
  if (!v) { toast('Informe o valor recebido.', 'error'); return; }
  A(Y()).meses[m] = { valor: moeda === 'USD' ? v * (ptx || state.ptax) : v, moeda, valorOrig: v, ptax: ptx, outros: num($('fOutros').value), nf: $('fNf').value, nfNum: $('fNfNum').value.trim(), obs: $('fObs').value.trim() };
  save(); renderAll(); toast('Mês salvo.', 'success');
  ['fValor', 'fPtax', 'fOutros', 'fNfNum', 'fObs'].forEach(id => $(id).value = '');
  const i = MESES.indexOf(m); if (i < 11) $('fMes').value = MESES[i + 1];
}
function removerMes(m) { confirmClick('mes-' + m, 'Apagar ' + m + '/' + Y() + '?', () => { delete A(Y()).meses[m]; save(); renderAll(); }); }
function toggleNF(m) { const x = A(Y()).meses[m]; x.nf = x.nf === 'sim' ? 'nao' : 'sim'; save(); renderAll(); }

// ---------- render: retiradas ----------
function renderRetiradas() {
  const y = Y(), p = P(y), acc = acumulado(y), rt = retiradasTotal(y), isAgora = acc * p.isencao;
  $('rTotal').textContent = fmt0(rt);
  $('rTotalHint').textContent = acc ? pct(rt / acc) + ' do faturado até agora' : '–';
  $('rIsento').textContent = fmt0(isAgora);
  $('rLivre').textContent = fmt0(Math.max(0, isAgora - rt));
  $('rLivreHint').textContent = 'até o fim do ano: ' + fmt0(Math.max(0, projecao(y) * p.isencao - rt));
  $('rTrib').textContent = fmt0(Math.max(0, rt - isAgora));
  if (!$('rData').value) $('rData').value = hojeISO();
  const lista = A(y).retiradas.slice().sort((a, b) => b.data.localeCompare(a.data));
  const tipos = { pix: 'PIX MEI → PF', cartao: 'Gasto pessoal no MEI', outro: 'Outro' };
  let h = '<table><thead><tr><th>Mês</th><th class="num">Faturado</th><th class="num">Retirado</th><th class="num">Ficou no MEI</th></tr></thead><tbody>';
  MESES.forEach((m, i) => {
    const f = totalMes(y, m), r = A(y).retiradas.filter(x => x.data.slice(5, 7) === m).reduce((s, x) => s + x.valor, 0);
    if (!f && !r) return;
    h += '<tr><td>' + NOMES[i] + '/' + y.slice(2) + '</td><td class="num">' + fmt(f) + '</td><td class="num">' + fmt(r) + '</td><td class="num">' + fmt(f - r) + '</td></tr>';
  });
  h += '</tbody></table>';
  if (lista.length) {
    h += '<div class="section-header"><div class="section-title">Lançamentos</div></div><table><thead><tr><th>Data</th><th>Tipo</th><th class="num">Valor</th><th></th></tr></thead><tbody>';
    lista.forEach(r => h += '<tr><td>' + r.data.split('-').reverse().join('/') + '</td><td>' + tipos[r.tipo] + '</td><td class="num">' + fmt(r.valor) + '</td><td><button class="btn btn-sm btn-ghost" data-c="removerRetirada:' + Number(r.id) + '">×</button></td></tr>');
    h += '</tbody></table>';
  } else h += '<div class="small muted" style="margin-top:8px;">Nenhuma retirada registrada em ' + y + '. Sem registros, o IRPF assume que você retira tudo, menos o DAS e as despesas.</div>';
  $('retTable').innerHTML = h;
}
function salvarRetirada() {
  const d = $('rData').value, v = num($('rValor').value);
  if (!d || !v) { toast('Informe data e valor.', 'error'); return; }
  const y = d.slice(0, 4);
  if (!state.anos[y]) { toast('Ano fora do painel (2026–2028).', 'error'); return; }
  state.anos[y].retiradas.push({ id: Date.now(), data: d, valor: v, tipo: $('rTipo').value });
  if (A(y).irpf.modo === 'auto') A(y).irpf.modo = 'retiradas';
  save(); renderAll(); $('rValor').value = ''; toast('Retirada registrada em ' + y + '.', 'success');
}
function removerRetirada(id) { confirmClick('ret-' + id, 'Apagar retirada?', () => { const a = A(Y()); a.retiradas = a.retiradas.filter(r => r.id !== id); save(); renderAll(); }); }

// ---------- render: IRPF ----------
function renderIRPF() {
  const y = Y(), a = A(y), p = P(y);
  $('irpfTitle').textContent = 'IRPF ' + (+y + 1) + ' (ano-calendário ' + y + ')';
  $('irpfStatus').textContent = p.irpfStatus;
  $('irpfStatus').className = 'tag ' + (y === '2026' ? 'ok' : 'warn');
  if (document.activeElement && ['iModo', 'iManual', 'iOutros', 'iDed', 'iDesp'].includes(document.activeElement.id)) {} else {
    $('iModo').value = a.irpf.modo; $('iManual').value = a.irpf.manual || ''; $('iOutros').value = a.irpf.outros || ''; $('iDed').value = a.irpf.ded || ''; $('iDesp').value = a.irpf.desp || '';
  }
  $('iManualWrap').style.visibility = a.irpf.modo === 'manual' ? 'visible' : 'hidden';
  const rec = projecao(y), ir = irpfAno(y), dist = distAno(y);
  $('iDist').textContent = fmt0(dist);
  $('iDistHint').textContent = 'receita projetada ' + fmt0(rec) + (dist < rec ? ' · ' + fmt0(rec - dist) + ' ficam no MEI' : '');
  $('iIsento').textContent = fmt0(ir.isento);
  $('iIsentoHint').textContent = 'teto: ' + fmt0(rec * p.isencao) + ' (32%)';
  $('iTrib').textContent = fmt0(ir.T);
  $('iTribHint').textContent = ir.T <= p.red.ateIsento ? 'até R$ 60 mil: imposto zerado' : ir.T < p.red.fim ? 'redução parcial (até R$ 88,2 mil)' : 'acima de R$ 88,2 mil: sem redução';
  $('iFinal').textContent = fmt(ir.final);
  $('iFinal').className = 'card-value sm ' + (ir.final > 0 ? 'danger' : 'accent');
  $('iFinalHint').textContent = 'modelo ' + ir.melhor + ' · ' + pct(rec ? ir.final / rec : 0) + ' da receita';
  const row = (l, s, c, b) => '<tr' + (b ? ' class="best"' : '') + '><td>' + l + '</td><td class="num">' + s + '</td><td class="num">' + c + '</td></tr>';
  $('iComp').innerHTML =
    row('Rendimentos tributáveis', fmt(ir.T), fmt(ir.T)) +
    row('(−) Desconto simplificado / deduções', fmt(ir.S.desc) + '<div class="small muted">20%, teto ' + fmt0(p.simplCap) + '</div>', fmt(ir.C.desc)) +
    row('Base de cálculo', fmt(ir.S.base), fmt(ir.C.base)) +
    row('Imposto pela tabela', fmt(ir.S.imp), fmt(ir.C.imp)) +
    row('(−) Redução Lei 15.270/2025', fmt(ir.S.red), fmt(ir.C.red)) +
    row('<b>Imposto devido</b>', '<b>' + fmt(ir.S.final) + '</b>' + (ir.melhor === 'simplificado' ? ' <span class="tag ok">melhor</span>' : ''), '<b>' + fmt(ir.C.final) + '</b>' + (ir.melhor === 'completo' ? ' <span class="tag ok">melhor</span>' : ''));
  const base = ir.melhor === 'completo' ? ir.C.base : ir.S.base;
  const fx = faixas(y, base), nomes = ['1ª — isenta', '2ª — 7,5%', '3ª — 15%', '4ª — 22,5%', '5ª — 27,5%'];
  let h = '', tot = 0;
  fx.forEach((f, i) => { tot += f.imp; h += '<tr' + (f.base ? '' : ' class="muted"') + '><td>' + nomes[i] + '</td><td class="num">' + (f.ate >= TOP ? 'acima' : fmt(f.ate)) + '</td><td class="num">' + fmt(f.base) + '</td><td class="num">' + pct(f.aliq) + '</td><td class="num">' + fmt(f.imp) + '</td></tr>'; });
  const red = ir.melhor === 'completo' ? ir.C.red : ir.S.red;
  h += '<tr><td colspan="4">Imposto pela tabela</td><td class="num">' + fmt(tot) + '</td></tr>';
  h += '<tr><td colspan="4">(−) Redução Lei 15.270/2025</td><td class="num">' + fmt(red) + '</td></tr>';
  h += '<tr class="best"><td colspan="4"><b>Imposto devido</b></td><td class="num"><b>' + fmt(ir.final) + '</b></td></tr>';
  $('iFaixas').innerHTML = h;
}
function onIRPFInput() {
  const a = A(Y());
  a.irpf.modo = $('iModo').value; a.irpf.manual = num($('iManual').value); a.irpf.outros = num($('iOutros').value); a.irpf.ded = num($('iDed').value); a.irpf.desp = num($('iDesp').value);
  clearTimeout(onIRPFInput.t); onIRPFInput.t = setTimeout(save, 700); renderIRPF(); renderOverview();
}

// ---------- render: simulador ----------
function simular(y, salMes, pctRet, cont, simp) {
  const rec = salMes * 12, z = zona(y, rec), p = P(y);
  const ir = calcIRPF(y, rec, Math.max(0, rec - dasAno(y)) * pctRet, 0, 0);
  const mei = z.id === 'retro' ? null : dasAno(y) + z.impExc + ir.final;
  const me = rec * simp + cont * 12;
  return { rec, z, ir, mei, me, das: dasAno(y) };
}
function renderSimulador() {
  if (!$('sAno').options.length) $('sAno').innerHTML = ANOS.map(y => '<option>' + y + '</option>').join('');
  if (!$('sAno').dataset.init) { $('sAno').value = '2027'; $('sAno').dataset.init = '1'; }
  const y = $('sAno').value, sal = num($('sSal').value), pr = num($('sPct').value) / 100, cont = num($('sCont').value), simp = num($('sSimp').value) / 100;
  const r = simular(y, sal, pr, cont, simp), L = P(y).limite;
  $('sRec').textContent = fmt0(r.rec);
  $('sZona').innerHTML = '<span class="tag ' + r.z.cls + '">' + r.z.label + '</span> · limite ' + fmt0(L);
  if (r.mei == null) { $('sMei').textContent = 'não cabe'; $('sMeiHint').textContent = 'passa de ' + fmt0(L * 1.2) + ': desenquadramento retroativo'; }
  else { $('sMei').textContent = fmt0(r.mei); $('sMeiHint').textContent = 'DAS ' + fmt0(r.das) + (r.z.impExc ? ' + excesso ' + fmt0(r.z.impExc) : '') + ' + IRPF ' + fmt0(r.ir.final) + ' · ' + pct(r.mei / r.rec) + ' · líquido ' + fmt0(r.rec - r.mei); }
  $('sMe').textContent = fmt0(r.me);
  $('sMeHint').textContent = 'Simples ' + fmt0(r.rec * simp) + ' + contador ' + fmt0(cont * 12) + ' · líquido ' + fmt0(r.rec - r.me);
  $('sTabHint').textContent = 'ano ' + y + ' · ' + Math.round(pr * 100) + '% retirado';
  const sals = []; for (let s = 5000; s <= 15000; s += 500) sals.push(s);
  let h = '<table><thead><tr><th class="num">Salário/mês</th><th class="num">Receita/ano</th><th>Zona</th><th class="num">Custo MEI</th><th class="num">Custo ME</th><th class="num">Líquido (melhor)</th><th class="num">Líquido/mês</th></tr></thead><tbody>';
  sals.forEach(s => {
    const x = simular(y, s, pr, cont, simp);
    const best = x.mei == null ? x.me : Math.min(x.mei, x.me), liq = x.rec - best;
    const isUser = Math.abs(s - sal) < 250;
    h += '<tr' + (isUser ? ' class="best"' : '') + '><td class="num">' + fmt0(s) + '</td><td class="num">' + fmt0(x.rec) + '</td><td><span class="tag ' + x.z.cls + '">' + x.z.label + '</span></td><td class="num">' + (x.mei == null ? '–' : fmt0(x.mei)) + '</td><td class="num">' + fmt0(x.me) + '</td><td class="num">' + fmt0(liq) + (x.mei != null && x.mei <= x.me ? '' : ' <span class="small muted">ME</span>') + '</td><td class="num"><b>' + fmt0(liq / 12) + '</b></td></tr>';
  });
  h += '</tbody></table>';
  $('sTable').innerHTML = h;
}

// ---------- render: despesas ----------
function renderDespesas() {
  const y = Y();
  if (!$('dData').value) $('dData').value = hojeISO();
  const lista = state.despesas.filter(d => (d.data || '').startsWith(y)).sort((a, b) => b.data.localeCompare(a.data));
  let tot = 0;
  if (!lista.length) { $('despTable').innerHTML = '<div class="card muted">Nenhuma despesa em ' + y + '.</div>'; $('dTotal').textContent = ''; return; }
  let h = '<table><thead><tr><th>Data</th><th>Fornecedor</th><th>Categoria</th><th class="num">Valor</th><th></th></tr></thead><tbody>';
  lista.forEach(d => { tot += d.valor; h += '<tr><td>' + d.data.split('-').reverse().join('/') + '</td><td><b>' + esc(d.forn) + '</b></td><td><span class="tag">' + esc(d.cat) + '</span></td><td class="num">' + fmt(d.valor) + (d.moeda === 'USD' ? '<div class="small muted">' + usd(d.valorOrig) + '</div>' : '') + '</td><td><button class="btn btn-sm btn-ghost" data-c="removerDespesa:' + Number(d.id) + '">×</button></td></tr>'; });
  h += '</tbody><tfoot><tr><td colspan="3">Total ' + y + '</td><td class="num">' + fmt(tot) + '</td><td></td></tr></tfoot></table>';
  $('despTable').innerHTML = h;
  $('dTotal').textContent = lista.length + ' registros · ' + fmt(tot);
}
function salvarDespesa() {
  const d = $('dData').value, f = $('dForn').value.trim(), v = num($('dValor').value), moeda = $('dMoeda').value;
  if (!d || !f || !v) { toast('Preencha data, fornecedor e valor.', 'error'); return; }
  state.despesas.push({ id: Date.now(), data: d, forn: f, cat: $('dCat').value, moeda, valorOrig: v, valor: moeda === 'USD' ? v * state.ptax : v });
  save(); renderDespesas(); renderDeclaracoes(); $('dForn').value = ''; $('dValor').value = ''; toast('Despesa adicionada.', 'success');
}
function removerDespesa(id) { confirmClick('desp-' + id, 'Apagar despesa?', () => { state.despesas = state.despesas.filter(d => d.id !== id); save(); renderDespesas(); renderDeclaracoes(); }); }

// ---------- render: prazos ----------
function renderPrazos() {
  const y = Y(), show = $('pShowDone').checked;
  $('prazosTitle').textContent = 'Calendário fiscal de ' + y;
  let h = '';
  prazosAno(y).forEach(p => {
    const feito = !!state.prazosFeitos[p.id], d = diasAte(p.data);
    if (feito && !show) return;
    let cls = '', dcls = '', txt = d > 0 ? 'em ' + d + 'd' : d === 0 ? 'hoje' : Math.abs(d) + 'd atrás';
    if (feito) { cls = 'done'; txt = 'feito'; }
    else if (d < 0) { cls = 'late'; dcls = 'late'; }
    else if (d <= 10) { cls = 'soon'; dcls = 'soon'; }
    h += '<div class="deadline-item ' + cls + '"><input type="checkbox" ' + (feito ? 'checked' : '') + ' data-m="togglePrazo:' + p.id + '"><div style="flex:1;"><div class="deadline-name">' + p.nome + '</div><div class="deadline-desc">' + p.desc + '</div></div><div class="deadline-date"><div class="deadline-days ' + dcls + '">' + txt + '</div><div>' + p.data.toLocaleDateString('pt-BR') + '</div></div></div>';
  });
  $('prazosLista').innerHTML = h || '<div class="card muted">Nada pendente em ' + y + '.</div>';
}
function togglePrazo(id) { state.prazosFeitos[id] = !state.prazosFeitos[id]; save(); renderAll(); }

// ---------- render: para declarar ----------
function renderDeclaracoes() {
  const y = Y(), n = +y, acc = acumulado(y), u = ultimoMes(y), rt = retiradasTotal(y);
  const p = P(y), a = A(y);
  const dist = rt > 0 && u === 12 ? rt : distAno(y);
  const ir = calcIRPF(y, u === 12 ? acc : projecao(y), dist, a.irpf.outros, a.irpf.ded);
  const desp = state.despesas.filter(d => (d.data || '').startsWith(y)).reduce((s, d) => s + d.valor, 0);
  const kv = (k, v) => '<div class="kv"><span>' + k + '</span><b>' + v + '</b></div>';
  $('decDasnTitle').textContent = 'DASN-SIMEI ' + (n + 1) + ' · até 31/05/' + (n + 1);
  $('decDasn').innerHTML =
    kv('Receita de comércio e indústria', fmt(0)) +
    kv('Receita de prestação de serviços', fmt(acc) + (u < 12 ? ' <span class="tag warn">' + u + '/12 meses</span>' : '')) +
    kv('Possuiu empregado?', 'Não') +
    kv('Excesso sobre o limite', acc > p.limite ? fmt(acc - p.limite) : 'nenhum') +
    kv('NFs pendentes no ano', MESES.filter(m => a.meses[m] && a.meses[m].nf !== 'sim').length);
  $('decIrpfTitle').textContent = 'DIRPF ' + (n + 1) + ' · ano-calendário ' + y;
  $('decIrpf').innerHTML =
    kv('Rendimentos isentos — lucros e dividendos (fonte: seu CNPJ MEI)', fmt(ir.isento)) +
    kv('Rendimentos tributáveis recebidos de PJ (fonte: seu CNPJ MEI)', fmt(ir.tribMEI)) +
    (a.irpf.outros ? kv('Outros rendimentos tributáveis PF', fmt(a.irpf.outros)) : '') +
    kv('Modelo recomendado', ir.melhor) +
    kv('Imposto estimado', fmt(ir.final)) +
    kv('Bens e direitos', 'participação no MEI (capital R$ 0) + saldos em 31/12') +
    kv('Despesas MEI com NF no ano (controle)', fmt(desp));
  $('decNote').innerHTML = '<strong>Base usada</strong>' + (u === 12 ? 'Ano completo lançado.' : 'Ano incompleto: receita projetada de ' + fmt0(projecao(y)) + '.') + ' Retirada considerada: ' + fmt0(dist) + (rt > 0 ? ' (retiradas registradas: ' + fmt0(rt) + ').' : ' (sem retiradas registradas — assume retirar tudo, menos DAS e despesas).') + ' Confira os valores com os informes antes de transmitir.';
}

// ---------- render: regras ----------
function renderRegras() {
  let h = '<table><thead><tr><th>Ano</th><th class="num">Limite MEI</th><th class="num">Tolerância (+20%)</th><th class="num">DAS mensal</th><th>Status</th><th class="num">Isenção lucro</th><th class="num">Desc. simplificado</th></tr></thead><tbody>';
  ANOS.forEach(y => {
    const p = P(y);
    h += '<tr><td><b>' + y + '</b></td><td class="num"><input type="number" step="1000" value="' + p.limite + '" style="width:110px;text-align:right" data-m="setParam:' + y + ':limite"></td><td class="num">' + fmt0(p.limite * 1.2) + '</td><td class="num"><input type="number" step="0.01" value="' + p.das + '" style="width:90px;text-align:right" data-m="setParam:' + y + ':das"></td><td class="small">' + esc(p.limiteStatus) + '<br><span class="muted">DAS: ' + esc(p.dasStatus) + '</span></td><td class="num">' + pct(p.isencao, 0) + '</td><td class="num">20% até ' + fmt0(p.simplCap) + '</td></tr>';
  });
  h += '</tbody></table><div style="margin-top:8px;"><button class="btn btn-sm" data-c="resetParams">Restaurar parâmetros padrão</button></div>';
  $('regrasTable').innerHTML = h;
  const t = tabelaOficial2026(), r = reducaoOficial();
  let g = '<table><thead><tr><th>Base de cálculo anual</th><th class="num">Alíquota</th><th class="num">Parcela a deduzir</th></tr></thead><tbody>';
  let ant = 0; t.forEach(f => { g += '<tr><td>' + (ant ? 'de ' + fmt(ant + 0.01) + ' ' : '') + (f.ate >= TOP ? 'acima' : 'até ' + fmt(f.ate)) + '</td><td class="num">' + pct(f.aliq) + '</td><td class="num">' + fmt(f.ded) + '</td></tr>'; ant = f.ate; });
  g += '</tbody></table><div class="card soft mt-16 small">Redução anual (Lei 15.270/2025): rendimentos tributáveis até ' + fmt(r.ateIsento) + ' → redução até ' + fmt(r.maxRed) + ' (imposto zerado). De ' + fmt(r.ateIsento + 0.01) + ' a ' + fmt(r.fim) + ' → redução = R$ 8.429,73 − 0,095575 × rendimentos. Acima disso, sem redução. Para 2027 e 2028 o painel assume a mesma tabela até a Receita publicar a nova.</div>';
  $('regrasIrpf').innerHTML = g;
}
function setParam(y, k, v) { state.params[y][k] = num(v); save(); renderAll(); toast('Parâmetro de ' + y + ' atualizado.', 'success'); }
function resetParams() { confirmClick('reset-params', 'Voltar todos os parâmetros ao padrão?', () => { state.params = defaultParams(); save(); renderAll(); }); }

// ---------- navegação ----------
function setAno(y) { state.anoAtivo = y; lembrarAno(y); renderAll(); }
function showTab(t) {
  abaAtual = t;
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.tab === t));
  document.querySelectorAll('.tab-content').forEach(x => x.classList.toggle('active', x.id === 'tab-' + t));
  pintaBase(); if (innerWidth <= 700) window.scrollTo(0, 0);
  renderAll();
}
function renderAll() {
  renderHeader(); renderOverview(); renderFaturamento(); renderRetiradas(); renderIRPF();
  renderSimulador(); renderDespesas(); renderPrazos(); renderDeclaracoes(); renderRegras();
}

// ---------- backup ----------
async function exportBackup() {
  if (!pronto) return;
  const quando = new Date().toISOString();
  try { await Arm.baixa('painel-fiscal-' + hojeISO() + '.json', JSON.stringify(Object.assign({}, state, { lastBackup: quando }), null, 2)); state.lastBackup = quando; save(); toast('Cópia exportada.', 'success'); }
  catch (e) { if (e && e.name === 'AbortError') return; toast('A cópia não foi exportada.', 'error'); }
}
function handleImport(e) {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const j = JSON.parse(ev.target.result);
      if (!j || typeof j !== 'object' || !(j.anos || j.faturamento)) throw new Error('formato');
      const novo = j.version === 2 ? normalizar(j) : normalizar(migrarV1(j));
      if (!pronto) { toast('Espere o painel terminar de carregar.', 'error'); return; }
      const aplicar = () => { const mud = atualizarRegras(novo); novo.nome = novo.nome || state.nome; novo.sub = novo.sub || state.sub; state = novo; lembrarAno(state.anoAtivo); save(); renderAll(); toast('Backup restaurado.' + (mud.length ? ' Atualizei: ' + mud.join(' e ') + '.' : ''), 'success'); };
      if (bancoVazio()) aplicar(); else confirmarBackup(aplicar);
    } catch (err) { toast('Arquivo inválido.', 'error'); }
    e.target.value = '';
  };
  reader.readAsText(file);
}

// ---------- init ----------
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));
$('ptaxInput').addEventListener('change', e => { const v = num(e.target.value); if (v > 0) { state.ptax = v; save(); renderAll(); toast('PTAX padrão atualizada.', 'success'); } });
['fValor', 'fPtax', 'fMoeda'].forEach(id => $(id).addEventListener('input', previewMes));
$('fMes').addEventListener('change', () => { if (A(Y()).meses[$('fMes').value]) editarMes($('fMes').value); });
$('fEsperada').addEventListener('change', e => { A(Y()).esperada = num(e.target.value); save(); renderAll(); });
['iModo', 'iManual', 'iOutros', 'iDed', 'iDesp'].forEach(id => $(id).addEventListener('input', onIRPFInput));
['sAno', 'sSal', 'sPct', 'sCont', 'sSimp'].forEach(id => $(id).addEventListener('input', renderSimulador));
$('pShowDone').addEventListener('change', renderPrazos);
// ---------- celular: botões embaixo ----------
const ICO = { overview: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', faturamento: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>', retiradas: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>', prazos: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>', mais: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>' };
const PRINC = [['overview', 'Início'], ['faturamento', 'Faturamento'], ['retiradas', 'Retiradas'], ['prazos', 'Prazos'], ['mais', 'Mais']];
const RESTO = [['irpf', 'IRPF'], ['despesas', 'Despesas MEI'], ['simulador', 'Simulador salarial'], ['declaracoes', 'Para declarar'], ['regras', 'Regras, aparelhos e cópia']];
function pintaBase() { $('base').innerHTML = PRINC.map(([k, n]) => { const at = k === abaAtual || (k === 'mais' && RESTO.some(r => r[0] === abaAtual)); return '<button type="button" data-c="irPara:' + k + '"' + (at ? ' class="active" aria-current="page"' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true"' + (k === 'mais' ? ' style="stroke-width:3.4"' : '') + '>' + ICO[k] + '</svg>' + n + '</button>'; }).join(''); }
function irPara(k) { document.querySelectorAll('.veu').forEach(v => v.remove()); if (k !== 'mais') return showTab(k); janela('Mais', '<div class="mais">' + RESTO.map(([a, n]) => '<button type="button" data-c="irPara:' + a + '">' + n + '</button>').join('') + '</div>', '<button class="btn" data-n>Fechar</button>'); }

// ---------- aparelhos ----------
function pintaAparelhos() {
  $('aparelhos').innerHTML = Arm.tipo === 'claude'
    ? '<p style="margin-bottom:12px">O mesmo painel, com os mesmos dados, no iPhone e no navegador do computador. No iPhone ele abre sem internet.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" data-c="conectar:iphone">Conectar iPhone</button><button class="btn" data-c="conectar:pc">Abrir no computador</button></div>'
    : '<p style="margin-bottom:12px">Este aparelho está ligado à sua planilha no Drive. Os dados ficam guardados aqui para abrir sem internet.</p><button class="btn" data-c="sairAparelho">Desligar este aparelho</button>';
}
async function conectar(onde) {
  let u = null; try { u = await Arm.link(); } catch (e) { toast('Não consegui ler o código na planilha. Toque em Sincronizar e tente de novo.', 'error'); return; }
  if (!u) { toast('A ligação com a planilha ainda não foi concluída.', 'error'); return; }
  if (onde === 'pc') { janela('Abrir no computador', '<p style="margin:8px 0 12px">Use este link uma vez em cada navegador. Ele leva o código que liga o site aos seus dados, então não mande para ninguém.</p><input type="text" readonly value="' + esc(u) + '" aria-label="Link de conexão">', '<button class="btn" data-n>Fechar</button><a class="btn btn-primary" style="text-decoration:none" target="_blank" rel="noopener" href="' + esc(u) + '">Abrir o site</a>'); return; }
  const q = qrcode(0, 'M'); q.addData(u); q.make();
  janela('Conectar iPhone', '<ol><li>Aponte a câmera do iPhone para o código e abra no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b> e em <b>Adicionar à Tela de Início</b>.</li><li>Abra pelo ícone novo, com internet, para baixar os dados.</li></ol>' + q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }) + '<p class="small muted">Este código dá acesso aos seus dados. Não mande a imagem para ninguém.</p>', '<button class="btn btn-primary" data-n>Pronto</button>');
}
function sairAparelho() { const v = janela('Desligar este aparelho?', '<p class="small muted" style="margin:8px 0 0">Os dados saem deste aparelho e continuam no Drive. Para voltar, é só conectar de novo.</p>', '<button class="btn" data-n>Cancelar</button><button class="btn btn-primary" data-s>Desligar</button>'); v.querySelector('[data-s]').onclick = async () => { v.remove(); if (await Arm.sincroniza() === false && !/^Sincronizado/.test(Arm.texto()[0])) { toast('Há mudanças para enviar. Conecte à internet antes.', 'error'); return; } Arm.sai(); }; }
function porta(html) { const p = $('porta'); p.className = 'guia'; p.innerHTML = '<div>' + html + '</div>'; p.hidden = false; return p; }

// ---------- cliques e mudanças ----------
const ACOES = { salvarMes, salvarRetirada, salvarDespesa, exportBackup, resetParams, conectar, sairAparelho, irPara, setAno, editarMes, removerMes, toggleNF, togglePrazo, setParam, abrirImport: () => $('importFile').click(), sincronizar: () => Arm.sincroniza(), removerRetirada: id => removerRetirada(Number(id)), removerDespesa: id => removerDespesa(Number(id)) };
document.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; const [f, ...a] = b.dataset.c.split(':'); if (Object.hasOwn(ACOES, f)) ACOES[f](...a); });
document.addEventListener('change', e => { const b = e.target.closest('[data-m]'); if (!b) return; const [f, ...a] = b.dataset.m.split(':'); if (Object.hasOwn(ACOES, f)) ACOES[f](...a, e.target.value); });
$('importFile').addEventListener('change', handleImport);
addEventListener('beforeunload', e => { if (Arm.sujo()) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('visibilitychange', () => { if (document.hidden && onIRPFInput.t) { clearTimeout(onIRPFInput.t); onIRPFInput.t = 0; save(); } });

pintaBase(); pintaAparelhos();
Arm.inicia({
  chegou, estado: mostraEstado, parou(t) { mostraEstado(t); document.body.classList.add('carregando'); pronto = false; },
  porta: m => { porta('<h1>Conectar o painel</h1>' + (m ? '<p><b>' + esc(m) + '</b></p>' : '') + '<p>Este aparelho ainda não está ligado aos seus dados.</p><ol><li>Abra o Painel Fiscal no Claude, no computador.</li><li>Vá em <b>Regras & fontes</b>, na parte <b>Aparelhos</b>.</li><li>Escolha <b>Conectar iPhone</b> ou <b>Abrir no computador</b>.</li></ol>'); },
  instala: segue => { const p = porta('<h1>Quase lá</h1><p><b>Conectado.</b> Agora deixe o painel na sua Tela de Início:</p><ol><li>Toque em <b>Compartilhar</b>, na barra do Safari.</li><li>Escolha <b>Adicionar à Tela de Início</b>.</li><li>Deixe <b>Abrir como app</b> ligado e toque em <b>Adicionar</b>.</li></ol><p class="muted">Faça isso nesta mesma página. Depois, abra pelo ícone uma vez com internet para baixar os dados.</p><button class="btn" data-seguir>Usar aqui no navegador</button>'); p.querySelector('[data-seguir]').onclick = () => { p.hidden = true; segue(); }; }
});
