/* Motor de sincronização, igual no Claude, no site e no iPhone.
   Cada item tem um horário de edição (em); entre duas versões do mesmo item vale a mais recente. Item apagado fica como d = null, para sumir nos outros aparelhos também. */
const Sinc = (() => {
  const M = new Map(), CAMINHO = /^(config|meses|retiradas|despesas|prazos)\/[\w-]{1,60}$/;
  const copia = o => o == null ? null : JSON.parse(JSON.stringify(o));
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  return {
    M, copia, canon,
    muda(p, d) { M.set(p, { em: Math.max(Date.now(), (M.get(p)?.em || 0) + 1), d: copia(d) }); },
    /* recebe [{p, em, d}] e devolve os caminhos que mudaram aqui */
    junta(lista) {
      const mud = [];
      for (const o of lista) {
        if (!o || !CAMINHO.test(o.p) || !(o.em > 0) || (o.d !== null && (typeof o.d !== 'object' || Array.isArray(o.d)))) continue;
        const a = M.get(o.p); if (a && a.em >= o.em) continue;
        M.set(o.p, { em: o.em, d: copia(o.d) }); if (!a || canon(a.d) !== canon(o.d)) mud.push(o.p);
      }
      return mud;
    },
    visao() { const v = new Map(); M.forEach((x, p) => { if (x.d) v.set(p, x.d); }); return v; },
    lista: ps => [...(ps || M.keys())].filter(p => M.has(p)).map(p => ({ p, em: M.get(p).em, d: M.get(p).d })),
    linha: o => [o.p, 'e' + o.em, o.d === null ? 'x' : '~' + JSON.stringify(o.d)],
    deLinha(l) { try { return { p: String(l[0]), em: +String(l[1]).slice(1), d: l[2] === 'x' ? null : JSON.parse(String(l[2]).slice(1)) }; } catch (e) { return null; } },
    hora: ms => { const d = new Date(ms), h = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? 'às ' + h : 'em ' + d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ', ' + h; }
  };
})();
