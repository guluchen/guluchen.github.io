import {esc,icon} from './render.js?v=wp1';

export function expandButton(t){
  return t?.qpf?.inline?'<button type="button" class="textbtn macro-open" data-action="show-expansion">'+icon('code')+'View expanded QPF'+icon('right')+'</button>':'';
}
export function expansionHTML(code,id){
  const url=new URL(location.href);
  url.hash=new URLSearchParams({q:code,e:id}).toString();
  return `<div class="docs definition qpf-preview">
    <p>These are the gates produced by the WebAssembly parser. Each parameter has been substituted. Fresh loop indices keep nested variables separate. Loops keep their bounds.</p>
    <p><code>circuit { A; B; }(Q)</code> means <code>A(B(Q))</code>. The gate sequence runs A first. Its weakest precondition is computed from Q in reverse gate order.</p>
    <div class="qpf-actions"><button class="secondary" type="button" data-action="copy-expansion">${icon('copy')}Copy expanded QPF</button>
    <a href="${esc(url.href)}" target="_blank" rel="noopener">Open in a new editor ${icon('external')}</a></div>
    <pre id="qpf-expanded">${esc(code)}</pre>
    <p>The new tab keeps your original program intact. Select Run solver there to verify this expanded version.</p>
  </div>`;
}
