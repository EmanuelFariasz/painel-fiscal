/* Painel fora do Claude (iPhone e site): guarda tudo no aparelho, abre sem internet e troca as mudanças com a planilha quando há conexão. */
const Arm = (() => {
  const K = 'painel-fiscal:'; const ls = { g(k, p) { try { const v = localStorage.getItem(K + k); return v == null ? p : JSON.parse(v); } catch (e) { return p; } }, s(k, v) { try { localStorage.setItem(K + k, JSON.stringify(v)); return true; } catch (e) { cheio = true; return false; } } };
  let cheio = false, h = null, anda = false, denovo = false, t = 0, erro = '', codigo = '', ult = ls.g('ult', 0); const fila = new Set(ls.g('fila', []));
  const par = () => ls.g('par', null), guarda = () => { ls.s('dados', Sinc.lista()); ls.s('fila', [...fila]); };
  const standalone = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches, iOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
  function pareia(s) { try { const j = JSON.parse(atob(s.trim().replace(/^.*parear-/, '').replace(/-/g, '+').replace(/_/g, '/'))); if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(j.u) || !/^\w{20,}$/.test(j.c)) return false; ls.s('par', { u: j.u, c: j.c }); return true; } catch (e) { return false; } }
  async function sincroniza() {
    const P = par(); if (!P) return false; if (anda) { denovo = true; return false; } clearTimeout(t); if (navigator.onLine === false) { h.estado(); return false; }
    anda = true; h.estado(); let ok = false; const vai = Sinc.lista([...fila].slice(0, 80));
    try {
      const c = new AbortController(), lim = setTimeout(() => c.abort(), 45000), r = await fetch(P.u, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ chave: P.c, ops: vai }), redirect: 'follow', signal: c.signal }), j = await r.json(); clearTimeout(lim);
      if (j.erro || !Array.isArray(j.docs)) throw { message: j.erro || 'A planilha respondeu de um jeito inesperado.' };
      vai.forEach(o => { if (Sinc.M.get(o.p)?.em === o.em) fila.delete(o.p); }); const vazio = !ult, mud = Sinc.junta(j.docs); ult = Date.now(); ls.s('ult', ult); erro = ''; guarda(); ok = true; if (mud.length || vazio) h.chegou(vazio);
    } catch (x) { erro = navigator.onLine === false || x instanceof TypeError ? 'rede' : x?.name === 'AbortError' ? 'A planilha demorou para responder.' : x instanceof SyntaxError ? 'A planilha respondeu de um jeito inesperado.' : x?.message || 'Não consegui sincronizar.'; }
    anda = false; h.estado(); if (denovo || ok && fila.size) { denovo = false; marca(1200); } return ok;
  }
  function marca(ms) { clearTimeout(t); t = setTimeout(sincroniza, ms); }
  if (location.hash.startsWith('#parear-')) { codigo = pareia(location.hash) ? 'ok' : 'ruim'; if (codigo === 'ok' && !iOS()) history.replaceState(null, '', location.pathname); }
  return {
    tipo: 'site', sincroniza, sujo: () => false,
    async inicia(x) {
      h = x; if (!par()) return h.porta(codigo === 'ruim' ? 'Este código de conexão não é válido. Gere outro no painel do Claude.' : '');
      const liga = async () => {
        Sinc.junta(ls.g('dados', [])); if (ult) h.chegou(true); else { h.estado(); if (!(await sincroniza()) && !ult) h.estado(); }
        marca(300); setInterval(() => { if (!document.hidden) marca(0); }, 60000); addEventListener('online', () => marca(200)); addEventListener('offline', () => h.estado());
        document.addEventListener('visibilitychange', () => { if (!document.hidden) marca(300); else if (fila.size) sincroniza(); });
        addEventListener('storage', e => { if (e.key === K + 'dados' && Sinc.junta(ls.g('dados', [])).length) h.chegou(); }); try { navigator.storage?.persist?.(); } catch (e) { }
      };
      if (codigo === 'ok' && iOS() && !standalone()) h.instala(liga); else liga();
    },
    grava(ps) { ps.forEach(p => fila.add(p)); guarda(); marca(1000); },
    texto() {
      const n = fila.size, p = n ? ' · ' + n + (n === 1 ? ' mudança' : ' mudanças') + ' para enviar' : ''; if (cheio) return ['Este aparelho está sem espaço para guardar os dados.', true]; if (anda) return ['Sincronizando com o Drive…', false];
      if (navigator.onLine === false || erro === 'rede') return ['Sem internet' + (ult ? ' · dados de ' + Sinc.hora(ult).replace(/^às /, 'hoje, ').replace(/^em /, '') : '') + p, false]; if (erro) return [erro + p, true]; return [ult ? 'Sincronizado com o Drive ' + Sinc.hora(ult) + p : 'Baixando seus dados…', false];
    },
    sai() { if (fila.size && navigator.onLine === false) return false; ['par', 'dados', 'fila', 'ult'].forEach(k => localStorage.removeItem(K + k)); location.hash = ''; location.reload(); return true; },
    async baixa(nome, texto) { const f = new File([texto], nome, { type: 'application/json' }); if (iOS() && navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f] }); const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = nome; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }
  };
})();
/* versão nova do app: procura ao abrir e ao voltar, e troca sozinha quando ninguém está digitando */
if ('serviceWorker' in navigator && isSecureContext) {
  const sw = navigator.serviceWorker, tinha = !!sw.controller; let nova = false, vez = Date.now();
  const troca = () => { if (nova && !/^(INPUT|SELECT)$/.test(document.activeElement?.tagName || '')) { nova = false; location.reload(); } };
  sw.addEventListener('controllerchange', () => { if (tinha) { nova = true; troca(); setInterval(troca, 4000); } });
  sw.register('sw.js', { updateViaCache: 'none' }).then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - vez > 6e4) { vez = Date.now(); r.update().catch(() => { }); } })).catch(() => { });
}
