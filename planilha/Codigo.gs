// Painel fiscal: liga o app (iPhone e site) à planilha. Roda na conta do dono da planilha.
// "dados" guarda a versão mais recente de cada item; "entrada" recebe o que o painel do Claude manda. As outras abas são só para leitura.
const prop = () => PropertiesService.getScriptProperties();
const aba = n => SpreadsheetApp.getActive().getSheetByName(n);
const sai = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
const VALE = /^(config|meses|retiradas|despesas|prazos)\/[\w-]{1,60}$/;

/** Rode uma vez: cria o código de conexão e monta as abas de leitura. */
function instalar() {
  if (!prop().getProperty('chave')) prop().setProperty('chave', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  aba('iPhone').getRange('A2').setValue(prop().getProperty('chave'));
  troca([], true);
}
/** Troca o código de conexão. Os aparelhos ligados param de sincronizar até ler o QR code de novo. */
function novoCodigo() { prop().deleteProperty('chave'); instalar(); }
/** Ao abrir a planilha, inclui o que chegou e atualiza as abas de leitura. */
function onOpen() { troca([], true); }

function doGet() { return ContentService.createTextOutput('Painel fiscal: serviço no ar.'); }
function doPost(ev) {
  try {
    const p = JSON.parse(ev.postData.contents), k = prop().getProperty('chave');
    if (!k || p.chave !== k) return sai({ erro: 'Código de conexão inválido. Leia o QR code de novo.' });
    return sai({ docs: troca(Array.isArray(p.ops) ? p.ops : []) });
  } catch (x) { return sai({ erro: 'A planilha não respondeu: ' + String(x.message || x).slice(0, 120) }); }
}

function le(s) {
  const n = s.getLastRow() - 1; if (n < 1) return [];
  return s.getRange(2, 1, n, 3).getValues().map(l => { try { return { p: String(l[0]), em: +String(l[1]).slice(1), d: l[2] === 'x' ? null : JSON.parse(String(l[2]).slice(1)) }; } catch (e) { return null; } });
}
function troca(ops, refaz) {
  const trava = LockService.getScriptLock(); trava.waitLock(25000);
  try {
    const S = aba('dados'), E = aba('entrada'), M = new Map(), chegou = le(E); let mudou = false;
    le(S).forEach(o => { if (o && VALE.test(o.p)) M.set(o.p, o); });
    for (const o of chegou.concat(ops.slice(0, 500))) {
      if (!o || !VALE.test(o.p) || !(o.em > 0) || (o.d !== null && (typeof o.d !== 'object' || Array.isArray(o.d)))) continue;
      const a = M.get(o.p); if (a && a.em >= o.em) continue; if (JSON.stringify(o.d).length > 45000) continue;
      M.set(o.p, { p: o.p, em: o.em, d: o.d }); mudou = true;
    }
    const docs = [...M.values()].sort((a, b) => a.p < b.p ? -1 : 1);
    if (mudou) {
      if (S.getMaxRows() < docs.length + 1) S.insertRowsAfter(S.getMaxRows(), docs.length + 200 - S.getMaxRows());
      S.getRange(2, 1, docs.length, 3).setValues(docs.map(o => [o.p, 'e' + o.em, o.d === null ? 'x' : '~' + JSON.stringify(o.d)])); SpreadsheetApp.flush();
    }
    if (chegou.length) { if (E.getMaxRows() < chegou.length + 20) E.insertRowsAfter(E.getMaxRows(), 200); E.deleteRows(2, chegou.length); }
    if (mudou || refaz) leitura(docs);
    return docs;
  } finally { SpreadsheetApp.flush(); trava.releaseLock(); }
}

/** Monta as abas para ler e baixar em Excel. O que for escrito nelas à mão é substituído. */
function leitura(docs) {
  const de = c => docs.filter(o => o.d && o.p.indexOf(c + '/') === 0).map(o => Object.assign({ _id: o.p.split('/')[1] }, o.d)), feito = {}, anos = {};
  de('prazos').forEach(x => feito[x._id] = !!x.feito); de('config').forEach(x => { if (x._id.indexOf('ano-') === 0) anos[x._id.slice(4)] = x; });
  const m = de('meses').sort((a, b) => a._id < b._id ? -1 : 1), r = de('retiradas').sort((a, b) => a.data < b.data ? -1 : 1), g = de('despesas').sort((a, b) => a.data < b.data ? -1 : 1);
  const tot = x => (x.valor || 0) + (x.outros || 0), dia = s => String(s || '').split('-').reverse().join('/'), tx = s => { const v = String(s == null ? '' : s); return /^[=+\-@]/.test(v) ? "'" + v : v; }, T = { pix: 'PIX MEI → PF', cartao: 'Gasto pessoal no MEI', outro: 'Outro' };
  poe('Resumo', ['Ano', 'Faturado', 'Limite MEI', '% do limite', 'Retirado', 'Lucro isento (até)', 'Despesas MEI', 'DAS no ano'], Object.keys(anos).sort().map(y => {
    const P = anos[y].params || {}, f = m.filter(x => x._id.indexOf(y) === 0).reduce((s, x) => s + tot(x), 0), so = l => l.filter(x => String(x.data).indexOf(y) === 0).reduce((s, x) => s + (x.valor || 0), 0);
    return [+y, f, P.limite || 0, P.limite ? f / P.limite : 0, so(r), f * (P.isencao || 0), so(g), (P.das || 0) * 12 - (P.dasIni ? P.dasIni.ate * (P.das - P.dasIni.valor) : 0)];
  }), { 2: 'R$ #,##0.00', 3: 'R$ #,##0.00', 4: '0.0%', 5: 'R$ #,##0.00', 6: 'R$ #,##0.00', 7: 'R$ #,##0.00', 8: 'R$ #,##0.00' });
  poe('Faturamento', ['Mês', 'Recebido', 'Outras receitas', 'Total', 'PTAX', 'NF emitida', 'Nº da NF', 'DAS pago', 'Observação'], m.map(x => [x._id.slice(5) + '/' + x._id.slice(0, 4), x.valor || 0, x.outros || 0, tot(x), x.ptax || '', x.nf === 'sim' ? 'Sim' : 'Não', tx(x.nfNum), feito['das-' + x._id.slice(0, 4) + '-' + (+x._id.slice(5))] ? 'Sim' : 'Não', tx(x.obs)]), { 1: '@', 2: 'R$ #,##0.00', 3: 'R$ #,##0.00', 4: 'R$ #,##0.00', 5: '0.0000' });
  poe('Retiradas', ['Data', 'Valor', 'Tipo'], r.map(x => [dia(x.data), x.valor || 0, T[x.tipo] || tx(x.tipo)]), { 1: '@', 2: 'R$ #,##0.00' });
  poe('Despesas', ['Data', 'Fornecedor', 'Categoria', 'Valor', 'Moeda', 'Valor original'], g.map(x => [dia(x.data), tx(x.forn), tx(x.cat), x.valor || 0, x.moeda || 'BRL', x.valorOrig || 0]), { 1: '@', 4: 'R$ #,##0.00' });
}
function poe(nome, cab, linhas, fmt) {
  const s = aba(nome), n = s.getLastRow(); if (n > 1) s.getRange(2, 1, n - 1, Math.max(cab.length, s.getLastColumn())).clearContent();
  s.getRange(1, 1, 1, cab.length).setValues([cab]); if (!linhas.length) return;
  if (s.getMaxRows() < linhas.length + 1) s.insertRowsAfter(s.getMaxRows(), linhas.length + 100 - s.getMaxRows());
  Object.keys(fmt).forEach(c => s.getRange(2, +c, linhas.length, 1).setNumberFormat(fmt[c])); s.getRange(2, 1, linhas.length, cab.length).setValues(linhas);
}
