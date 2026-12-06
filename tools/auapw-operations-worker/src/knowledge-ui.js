/* Embedded inside the authenticated AUAPW shell. No imports or independent session. */
const KW_LIMITS = Object.freeze({ bytes: 1048576, section: 12000, sections: 128, content: 24000 });
const KW_UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const KW_VERSION = /^[a-f0-9]{64}$/;
const KW_CATEGORIES = ['fitment','engines','transmissions','parts_catalog','sourcing','sales_objections','customer_support','shipping_orders','returns_disputes','payments_quotes','policies','workshop_guidance','part_history','customer_history','marketing_content','general'];
const KW_ROLES = ['sales_agent','support_team','developer_team','buying_team','finance_team'];
const KW_VIEWS = ['all','faq','rebuttal','history','manage','upload','revisions'];
const KW = { owner: null, turn: 0, request: null, editor: null, upload: null, history: null, selectedRevision: null };

function kwOwner() { return S.user ? JSON.stringify([S.user.id || '', S.user.email || '', S.user.role || '', S.meta.identityMode || '']) : null; }
function clearKnowledgeWorkspaceSession() {
  if ($('#kw-workspace')) $('#page').innerHTML = '';
  KW.owner = null; KW.turn++; KW.request = null; KW.editor = null; KW.upload = null; KW.history = null; KW.selectedRevision = null;
}
function kwClaimOwner() {
  const owner = kwOwner();
  if (KW.owner !== owner) { clearKnowledgeWorkspaceSession(); KW.owner = owner; }
  return owner;
}
function kwCurrent(request) { return !!request && request.owner === kwOwner() && request.turn === KW.turn && request.requestId === S.request
  && (request.denied || S.meta.knowledge?.canRead === true && (!['manage','upload','revisions'].includes(request.view) || kwCanManage())); }
function kwCanManage() { return !!S.user && S.meta.knowledge?.canManage === true; }
function kwError(error) { return error instanceof Error ? error.message : 'The saved result could not be verified. No further action was sent.'; }
function kwHandleAccessDenial(error, request) {
  if (![401,403].includes(error?.status)) return false;
  const owner = kwOwner();
  // A response from a previous signed-in identity must not erase a new account's work.
  if (owner && request?.owner !== owner) return true;
  const display = owner && request?.requestId === S.request && request?.turn === KW.turn;
  clearKnowledgeWorkspaceSession(); KW.owner = owner;
  if (display) {
    const denied = {...request, owner, turn:++KW.turn, denied:true}; KW.request = denied;
    kwPage(denied,'Knowledge access denied','Private drafts, upload receipts and saved revision details have been cleared from this session.',kwAlert(kwError(error),true));
  }
  return true;
}
function kwLabel(items, key) { return (items || []).find(item => item.key === key)?.label || String(key || 'Not specified').replaceAll('_', ' '); }
function kwRoleLabel(role) { return kwLabel(S.meta.knowledge?.roles, role); }
function kwCategoryLabel(category) { return kwLabel(S.meta.knowledge?.categories, category); }
function kwDate(value) { return value ? datetime(value) : 'Not recorded'; }
function kwCopy(value) { return JSON.parse(JSON.stringify(value)); }
function kwRoute(view, params = {}) {
  const query = params instanceof URLSearchParams ? new URLSearchParams(params) : new URLSearchParams(Object.entries(params).filter(([,value]) => value != null && value !== ''));
  return 'knowledge/' + view + (query.size ? '?' + query.toString() : '');
}
function kwGo(view, params) { navigate(kwRoute(view, params)); }
function kwAlert(message, error = false) { return `<div class="alert ${error ? 'error' : 'warning'}" role="${error ? 'alert' : 'status'}">${icon('info')}<p>${esc(message)}</p></div>`; }
function kwText(value, min, max) { return typeof value === 'string' && value.length >= min && value.length <= max; }
function kwValidTime(value, nullable = false) { return (nullable && value === null) || (typeof value === 'string' && Number.isFinite(Date.parse(value))); }
function kwValues(value, normalize = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The complete guidance fields could not be verified.');
  const out = { title: value.title, category: value.category, partType: value.partType, brand: value.brand ?? null, summary: value.summary, content: value.content, audience: value.audience, sourceLabel: value.sourceLabel };
  if (normalize) for (const key of ['title','summary','sourceLabel']) if (typeof out[key] === 'string') out[key] = out[key].trim();
  if (!kwText(out.title,2,160) || out.title !== out.title.trim() || !KW_CATEGORIES.includes(out.category) || !['engine','transmission','general'].includes(out.partType)
    || !(out.brand === null || (kwText(out.brand,1,60) && /^[a-z0-9-]+$/.test(out.brand))) || !kwText(out.summary,0,500) || out.summary !== out.summary.trim()
    || !kwText(out.content,1,KW_LIMITS.content) || out.content.includes('\u0000') || !kwText(out.sourceLabel,2,160) || out.sourceLabel !== out.sourceLabel.trim()
    || ['title','summary','sourceLabel'].some(key => /[\u0000-\u001f]/.test(out[key]))
    || !Array.isArray(out.audience) || !out.audience.length || out.audience.length > KW_ROLES.length || new Set(out.audience).size !== out.audience.length || out.audience.some(role => !KW_ROLES.includes(role))) {
    throw new Error('Provide a title (2–160 characters), source (2–160), complete text (1–24,000), valid category and at least one department. Brand must be a lowercase catalog slug.');
  }
  return { ...out, audience: [...out.audience] };
}
function kwSameValues(a, b) { try { return JSON.stringify(kwValues(a)) === JSON.stringify(kwValues(b)); } catch { return false; } }
function kwDocument(value) {
  if (!value || !KW_UUID.test(value.id) || value.origin !== 'managed' || !KW_VERSION.test(value.version) || !['draft','published','unpublished'].includes(value.status)
    || !kwValidTime(value.updatedAt) || !kwValidTime(value.publishedAt,true)) throw new Error('The exact saved document could not be verified.');
  return { ...value, values: kwValues(value.values), draft: value.draft === null ? null : kwValues(value.draft) };
}
function kwArticle(value, id) {
  if (!value || !kwText(value.id,1,180) || (id && value.id !== id) || !['builtin','managed'].includes(value.origin) || value.status !== 'published'
    || !KW_VERSION.test(value.version) || !kwValidTime(value.updatedAt,true) || !kwValidTime(value.publishedAt,true) || (value.origin === 'managed' && !KW_UUID.test(value.id))) throw new Error('The exact published article could not be verified.');
  return { ...value, ...kwValues(value) };
}
function kwList(value, page, managed = false) {
  if (!value || value.page !== page || value.pageSize !== 20 || typeof value.hasMore !== 'boolean' || typeof value.storageReady !== 'boolean' || !kwValidTime(value.checkedAt)
    || !Array.isArray(value.articles) || value.articles.length > 20 || (!managed && !['published_all','published_for_role'].includes(value.scope))) throw new Error('The requested guidance page could not be verified.');
  for (const item of value.articles) {
    if (!managed) kwArticle(item);
    else if (!item || !KW_UUID.test(item.id) || !KW_VERSION.test(item.version) || !['draft','published','unpublished'].includes(item.status) || typeof item.hasDraft !== 'boolean'
      || !kwText(item.title,2,160) || !KW_CATEGORIES.includes(item.category) || !kwText(item.sourceLabel,2,160) || !kwValidTime(item.updatedAt) || !kwValidTime(item.publishedAt,true)) throw new Error('A saved guidance row could not be verified.');
  }
  return value;
}
function kwHistory(value, articleId, page) {
  if (!value || value.articleId !== (articleId || null) || value.page !== page || value.pageSize !== 20 || typeof value.hasMore !== 'boolean' || !kwValidTime(value.checkedAt)
    || !Array.isArray(value.events) || value.events.length > 20) throw new Error('The exact saved revision history could not be verified.');
  for (const event of value.events) {
    const doc = kwDocument(event?.document);
    if (!KW_UUID.test(event.id) || !KW_UUID.test(event.articleId) || doc.id !== event.articleId || (articleId && event.articleId !== articleId)
      || event.nextVersion !== doc.version || !(event.previousVersion === null || KW_VERSION.test(event.previousVersion)) || !kwValidTime(event.createdAt)
      || !['create_draft','save_draft','publish','unpublish'].includes(event.intent) || !event.actor || ['id','name','email','role'].some(key => typeof event.actor[key] !== 'string')) throw new Error('The exact saved revision history could not be verified.');
  }
  return value;
}
function kwReceipt(result, body) {
  try {
    const doc = kwDocument(result?.document);
    if (result.requestId !== body.requestId || result.intent !== body.intent || typeof result.message !== 'string' || (body.articleId && doc.id !== body.articleId)) return false;
    if (body.intent === 'create_draft') return doc.status === 'draft' && doc.publishedAt === null && kwSameValues(doc.values,body.values) && kwSameValues(doc.draft,body.values);
    if (body.intent === 'save_draft') return kwSameValues(doc.draft,body.values);
    if (body.intent === 'publish') return doc.status === 'published' && doc.draft === null && !!doc.publishedAt && kwSameValues(doc.values,body.values);
    return body.intent === 'unpublish' && doc.status === 'unpublished';
  } catch { return false; }
}

const KW_STYLES = `<style>.kw-space{display:grid;gap:18px}.kw-tabs{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:20px}.kw-tabs .active{background:var(--teal);color:var(--canvas);border-color:var(--teal)}.kw-pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:13px;line-height:1.7;margin:0;padding:20px;background:var(--soft);border-radius:9px;max-height:65vh;overflow:auto;tab-size:4}.kw-cell{display:block;background:transparent;color:inherit;text-align:left;width:100%;padding:2px;line-height:1.5;min-width:65px}.kw-cell:hover{color:var(--teal);text-decoration:underline}.kw-meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-bottom:18px}.kw-meta dt{font-size:11px;color:var(--muted);margin-bottom:5px}.kw-meta dd{margin:0;overflow-wrap:anywhere;font-size:12px}.kw-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.kw-roles{display:flex;gap:12px;flex-wrap:wrap}.kw-roles label,.kw-check{display:flex;flex-direction:row;align-items:flex-start;gap:8px;font-size:12px}.kw-fields{border:0;padding:0;margin:0;min-width:0}.kw-fields:disabled{opacity:.7}.kw-editor-text{min-height:350px;white-space:pre;tab-size:4;font-family:ui-monospace,monospace;line-height:1.6}.kw-note{font-size:12px;line-height:1.65;color:var(--muted)}.kw-section{border:1px solid var(--line);padding:16px;border-radius:9px}.kw-section summary{cursor:pointer;font-weight:600}.kw-section pre{margin-top:12px}.kw-pagination{display:flex;justify-content:space-between;align-items:center;padding:16px;gap:10px}.kw-review{border:2px solid var(--teal)}.kw-status{min-height:20px}.kw-title{font-weight:700;color:var(--teal)}@media(max-width:650px){.kw-meta{grid-template-columns:1fr}.kw-pagination{flex-wrap:wrap}.kw-form .form-grid{grid-template-columns:1fr}.kw-form .full{grid-column:auto}}</style>`;
function kwNavigation(view) {
  const items = [['all','All guidance'],['faq','FAQs'],['rebuttal','Rebuttals'],['history','History playbooks'],...(kwCanManage() ? [['manage','Manage drafts'],['upload','Upload complete text'],['revisions','Saved revisions']] : [])];
  return `<nav class="kw-tabs" aria-label="Knowledge collections">${items.map(([key,label])=>`<button type="button" class="btn ${key===view?'active':''}" data-route="${kwRoute(key)}" ${key===view?'aria-current="page"':''}>${esc(label)}</button>`).join('')}</nav>`;
}
function kwPage(request, title, description, content) {
  if (!kwCurrent(request)) return false;
  const root = $('#page');
  root.innerHTML = KW_STYLES + pageHeader(title,description,'','AUAPW KNOWLEDGE') + kwNavigation(request.view) + `<div class="kw-space" id="kw-workspace">${content}</div>`;
  return true;
}
function kwVerbatim(id, text) { const element = $('#'+id); if (element) element.textContent = text; }
function kwOptions(items, selected, blank) { return (blank ? `<option value="">${esc(blank)}</option>` : '') + items.map(item=>`<option value="${esc(item.key)}" ${item.key===selected?'selected':''}>${esc(item.label)}</option>`).join(''); }
function kwQuery(request) {
  const p = request.params, page = Number(p.get('page') || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000) throw new Error('Choose a guidance page between 1 and 1,000.');
  const q = p.get('q') || '', brand = p.get('brand') || '', category = p.get('category') || '', partType = p.get('partType') || '';
  if (q.length > 120 || (brand && !/^[a-z0-9-]{1,60}$/.test(brand)) || (category && !KW_CATEGORIES.includes(category)) || (partType && !['engine','transmission','general'].includes(partType))) throw new Error('The search filters are not valid.');
  return {q,brand,category,partType,page,collection:['all','faq','rebuttal','history'].includes(request.view)?request.view:'all'};
}
function kwSearchForm(query) {
  return `<form id="kw-search" class="table-toolbar"><div class="search-field">${icon('search')}<input id="kw-q" name="q" aria-label="Search guidance" maxlength="120" value="${esc(query.q)}" placeholder="Search titles, guidance and sources"></div><select id="kw-filter-category" aria-label="Guidance category">${kwOptions(S.meta.knowledge.categories||[],query.category,'All categories')}</select><select id="kw-filter-type" aria-label="Part type">${kwOptions([{key:'engine',label:'Engines'},{key:'transmission',label:'Transmissions'},{key:'general',label:'General'}],query.partType,'All part types')}</select><input id="kw-filter-brand" aria-label="Brand catalog slug" maxlength="60" pattern="[a-z0-9-]+" placeholder="Brand slug (optional)" value="${esc(query.brand)}"><button class="btn" type="submit">Search</button></form>`;
}
function kwBindSearch(request) {
  const form = $('#kw-search'); if (!form) return;
  form.onsubmit = event => { event.preventDefault(); kwGo(request.view,{q:$('#kw-q').value.trim(),category:$('#kw-filter-category').value,partType:$('#kw-filter-type').value,brand:$('#kw-filter-brand').value.trim(),page:1}); };
}
function kwPager(request, result) {
  const link = page => { const p = new URLSearchParams(request.params); if(request.view!=='revisions')p.delete('id'); p.delete('edit'); p.set('page',page); return kwRoute(request.view,p); };
  return `<div class="kw-pagination"><span class="kw-note">Page ${result.page} · up to 20 records · Checked ${esc(kwDate(result.checkedAt))}</span><div class="kw-actions"><button class="btn" data-route="${esc(link(result.page-1))}" ${result.page===1?'disabled':''}>Previous</button><button class="btn" data-route="${esc(link(result.page+1))}" ${!result.hasMore||result.page>=1000?'disabled':''}>Next</button></div></div>`;
}
function kwCell(value, route, label, title = false) { return `<td><button type="button" class="kw-cell ${title?'kw-title':''}" data-route="${esc(route)}" aria-label="${esc(label)}">${esc(value ?? 'Not specified')}</button></td>`; }
function kwMetadata(values, extra = []) {
  const entries = [['Category',kwCategoryLabel(values.category)],['Part type',values.partType],['Brand',values.brand||'All brands'],['Departments',values.audience.map(kwRoleLabel).join(', ')],['Source',values.sourceLabel],...extra];
  return `<dl class="kw-meta">${entries.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;
}
async function kwReadCollection(request) {
  const id = request.params.get('id');
  if (id) return kwReadArticle(request,id);
  const query = kwQuery(request), response = await api('/api/knowledge?'+new URLSearchParams(Object.entries(query).filter(([,value])=>value!=='')));
  if (!kwCurrent(request)) return;
  const result = kwList(response,query.page);
  const title = kwLabel(S.meta.knowledge.collections,request.view);
  const rows = result.articles.map(article=>{
    const p = new URLSearchParams(request.params); p.set('id',article.id); const route = kwRoute(request.view,p), label = 'Open '+article.title;
    return `<tr>${kwCell(article.title,route,label,true)}${kwCell(kwCategoryLabel(article.category),route,label+' category')}${kwCell(article.partType,route,label+' part type')}${kwCell(article.brand||'All brands',route,label+' brand')}${kwCell(article.audience.map(kwRoleLabel).join(', '),route,label+' departments')}${kwCell(article.sourceLabel,route,label+' source')}${kwCell(article.origin==='builtin'?'AUAPW reference':'Published',route,label+' publication details')}</tr>`;
  }).join('');
  kwPage(request,title,'Search published company guidance. Open any field to read the exact article and its source.',`${!result.storageReady?kwAlert('Saved guidance storage is unavailable. Only the built-in AUAPW reference collection is shown; saved drafts and publications cannot be confirmed.'):''}<p class="kw-note">${esc(result.scope==='published_all'?'All published departments':'Published guidance for your department')}. ${esc(S.meta.knowledge.roleMappingNote||'')}</p><section class="card">${kwSearchForm(query)}${rows?`<div class="table-wrap"><table><thead><tr>${['Guidance','Category','Part type','Brand','Departments','Source','Publication'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty"><strong>No matching published guidance</strong><p>Change the filters or choose another collection.</p></div>'}${kwPager(request,result)}</section>`);
  kwBindSearch(request);
}
async function kwReadArticle(request, id) {
  if (!kwText(id,1,180)) throw new Error('Choose an exact article from the guidance index.');
  const result = await api('/api/knowledge?id='+encodeURIComponent(id));
  if (!kwCurrent(request)) return;
  if (!result?.article) throw new Error('This exact article is unavailable or is not published for your department.');
  const article = kwArticle(result.article,id), back = new URLSearchParams(request.params); back.delete('id');
  kwPage(request,article.title,'Published guidance for reference. Verify record-specific facts before making a customer commitment.',`<div class="kw-actions"><button class="btn" data-route="${esc(kwRoute(request.view,back))}">Back to collection</button><button class="btn" id="kw-copy-guidance">${icon('copy')}Copy complete guidance</button>${kwCanManage()?`<button class="btn primary" data-route="${esc(kwRoute('manage',{copy:article.id}))}">Copy to a private draft</button>${article.origin==='managed'?`<button class="btn" data-route="${esc(kwRoute('manage',{edit:article.id}))}">Open current editor</button><button class="btn" data-route="${esc(kwRoute('revisions',{id:article.id}))}">Saved revisions</button>`:''}`:''}</div><section class="card"><div class="card-body">${kwMetadata(article,[['Article ID',article.id],['Published',kwDate(article.publishedAt)],['Updated',kwDate(article.updatedAt)],['Version',article.version]])}<p class="kw-note">${esc(article.summary)}</p><div class="divider"></div><pre class="kw-pre" id="kw-article-text">${esc(article.content)}</pre></div></section>`);
  kwVerbatim('kw-article-text',article.content);
  const copy = $('#kw-copy-guidance'); if (copy) copy.onclick = async()=>{try{await navigator.clipboard.writeText(article.content);if(kwCurrent(request))toast('Complete guidance copied.');}catch{if(kwCurrent(request))toast('Clipboard access was unavailable. Select and copy the complete guidance text.',true);}};
}

function kwBlankValues() { return {title:'',category:'general',partType:'general',brand:null,summary:'',content:'',audience:['sales_agent','support_team'],sourceLabel:''}; }
function kwEditorDirty(editor) { return JSON.stringify(editor.values) !== JSON.stringify(editor.initial); }
function kwNewEditor(key, document, values) { return {key,document,values:kwCopy(values),initial:kwCopy(values),pending:null,busy:false,review:null,confirmed:false,error:'',message:'',rejected:false}; }
async function kwReadManagement(request) {
  const edit = request.params.get('edit'), copy = request.params.get('copy'), isNew = request.params.get('new') === '1';
  if (edit || copy || isNew) {
    const key = edit?'edit:'+edit:copy?'copy:'+copy:'new';
    if (KW.editor?.key === key) { kwPaintEditor(request); return; }
    if (KW.editor && (KW.editor.pending || kwEditorDirty(KW.editor))) {
      kwPage(request,'Draft work is still open','Finish the current draft or explicitly discard its unsaved changes before opening another editor.',kwAlert(KW.editor.pending?'A saved response is uncertain. Return to the original request and retry the same receipt.':'Your current unsaved draft has been retained.')+`<button class="btn primary" id="kw-return-editor">Return to retained draft</button>`);
      $('#kw-return-editor').onclick=()=>kwGo('manage',KW.editor.document?{edit:KW.editor.document.id}:KW.editor.key.startsWith('copy:')?{copy:KW.editor.key.slice(5)}:{new:1}); return;
    }
    if (edit) {
      if (!KW_UUID.test(edit)) throw new Error('Choose an exact saved article ID.');
      const response = await api('/api/admin/knowledge?id='+encodeURIComponent(edit)); if (!kwCurrent(request)) return;
      if (!response?.document) throw new Error('This saved article was not found.');
      const document = kwDocument(response.document); if (document.id !== edit) throw new Error('The server returned a different article.');
      KW.editor = kwNewEditor(key,document,document.draft||document.values);
    } else if (copy) {
      const response = await api('/api/knowledge?id='+encodeURIComponent(copy)); if (!kwCurrent(request)) return;
      const article = kwArticle(response?.article,copy); KW.editor = kwNewEditor(key,null,kwValues(article));
    } else KW.editor = kwNewEditor(key,null,kwBlankValues());
    kwPaintEditor(request); return;
  }
  const query = kwQuery(request), result = kwList(await api('/api/admin/knowledge?'+new URLSearchParams(Object.entries(query).filter(([,value])=>value!==''))),query.page,true);
  if (!kwCurrent(request)) return;
  const rows = result.articles.map(item=>{const route=kwRoute('manage',{edit:item.id}),label='Review '+item.title;return `<tr>${kwCell(item.title,route,label,true)}${kwCell(kwCategoryLabel(item.category),route,label+' category')}${kwCell(item.status,route,label+' publication')}${kwCell(item.hasDraft?'Private draft saved':'No separate draft',route,label+' draft')}${kwCell(item.brand||'All brands',route,label+' brand')}${kwCell(item.sourceLabel,route,label+' source')}${kwCell(kwDate(item.updatedAt),route,label+' saved time')}</tr>`;}).join('');
  kwPage(request,'Manage guidance','Draft changes stay private until an administrator reviews the exact saved content and publishes it.',`<div class="kw-actions"><button class="btn primary" data-route="${kwRoute('manage',{new:1})}" ${!result.storageReady?'disabled':''}>${icon('plus')}New private draft</button><button class="btn" data-route="${kwRoute('upload')}">Upload complete text</button><button class="btn" data-route="${kwRoute('revisions')}">Full saved history</button></div>${!result.storageReady?kwAlert('Guidance storage is not ready. Draft creation and publication are unavailable.'):''}<section class="card">${kwSearchForm(query)}${rows?`<div class="table-wrap"><table><thead><tr>${['Title','Category','Publication','Draft','Brand','Source','Updated'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty"><strong>No matching saved guidance</strong><p>Published AUAPW references can be copied into a new private draft.</p></div>'}${kwPager(request,result)}</section>`);
  kwBindSearch(request);
}
function kwValueFields(values, prefix, {upload = false,disabled = false} = {}) {
  const roles = S.meta.knowledge.roles || [], categories = S.meta.knowledge.categories || [];
  return `<fieldset class="kw-fields" ${disabled?'disabled':''}><div class="form-grid"><label class="full">${upload?'Upload title':'Title'}<input id="${prefix}-title" maxlength="${upload?120:160}" minlength="2" required value="${esc(values.title)}"></label><label>Category<select id="${prefix}-category">${kwOptions(categories,values.category)}</select></label><label>Part type<select id="${prefix}-partType">${kwOptions([{key:'general',label:'General'},{key:'engine',label:'Engine'},{key:'transmission',label:'Transmission'}],values.partType)}</select></label><label class="full">Brand slug (optional)<input id="${prefix}-brand" maxlength="60" pattern="[a-z0-9-]+" value="${esc(values.brand||'')}" placeholder="Example: ford"></label><div class="full"><div class="section-kicker">Departments allowed to read after publication</div><div class="kw-roles">${roles.map(role=>`<label><input type="checkbox" data-kw-role="${esc(role.key)}" data-kw-prefix="${prefix}" ${values.audience.includes(role.key)?'checked':''}>${esc(role.label)}</label>`).join('')}</div></div>${upload?'':`<label class="full">Summary<textarea id="${prefix}-summary" maxlength="500">${esc(values.summary)}</textarea></label><label class="full">Source label<input id="${prefix}-sourceLabel" maxlength="160" minlength="2" required value="${esc(values.sourceLabel)}"></label><label class="full">Complete guidance<textarea class="kw-editor-text" id="${prefix}-content" maxlength="24000" required spellcheck="false">${esc(values.content)}</textarea><span class="label-help">All saved content is visible. IDs, versions and recorded timestamps are read-only.</span></label>`}</div></fieldset>`;
}
function kwBindValues(prefix, values, onChange) {
  for (const key of ['title','category','partType','brand','summary','sourceLabel','content']) {
    const element = $('#'+prefix+'-'+key); if (!element) continue;
    element.oninput = element.onchange = () => { values[key] = key==='brand' ? element.value||null : element.value; onChange(); };
  }
  for (const checkbox of document.querySelectorAll(`[data-kw-prefix="${prefix}"]`)) checkbox.onchange = ()=>{
    values.audience = Array.from(document.querySelectorAll(`[data-kw-prefix="${prefix}"]:checked`),element=>element.dataset.kwRole); onChange();
  };
}
function kwReviewHTML(editor) {
  if (!editor.review) return '';
  const review = editor.review, values = review.values;
  return `<section class="card kw-review"><div class="card-header"><h2>${review.intent==='publish'?'Review exact publication':'Review removal from published guidance'}</h2><span class="badge">Explicit administrator action</span></div><div class="card-body kw-space">${kwMetadata(values,[['Article ID',editor.document.id],['Expected saved version',review.version]])}<strong>${esc(values.title)}</strong><p>${esc(values.summary)}</p><pre class="kw-pre" id="kw-review-text">${esc(values.content)}</pre><p class="kw-note">${review.intent==='publish'?'This exact content will become available to the selected departments. No customer messages are sent.':'This removes the published article from department searches. Saved content and revision history remain available to administrators.'}</p><label class="kw-check"><input id="kw-review-confirm" type="checkbox" ${editor.confirmed?'checked':''} ${editor.pending?'disabled':''}>I reviewed this exact content, department audience and saved version.</label><div class="kw-actions"><button class="btn ${review.intent==='publish'?'primary':'danger'}" id="kw-review-execute" ${editor.pending||!editor.confirmed?'disabled':''}>${review.intent==='publish'?'Publish this exact guidance':'Unpublish this article'}</button><button class="btn" id="kw-review-cancel" ${editor.pending?'disabled':''}>Cancel review</button></div></div></section>`;
}
function kwPaintEditor(request) {
  const editor = KW.editor; if (!editor || !kwCurrent(request)) return;
  const document = editor.document, locked = !!editor.pending || editor.busy;
  const retained = editor.pending ? kwAlert((editor.rejected?'The server rejected this request. No success is claimed. ':'The outcome is not yet confirmed. ')+'The original request ID and exact fields are retained. '+(editor.rejected?'Reload the saved article before changing it.':'Retry only this same request; do not create a second draft.'),true) : '';
  kwPage(request,document?'Edit saved guidance':'New private guidance draft','Save explicitly. Cancel discards local edits; publication requires a separate exact-content review.',`${document?`<div class="kw-actions"><button class="btn" data-route="${kwRoute('revisions',{id:document.id})}">Saved revisions</button>${document.status==='published'?`<button class="btn" data-route="${kwRoute('all',{id:document.id})}">Read published article</button>`:''}</div><details class="kw-section"><summary>Read-only document identity and saved version</summary><dl class="kw-meta"><div><dt>Article ID</dt><dd>${esc(document.id)}</dd></div><div><dt>Version</dt><dd>${esc(document.version)}</dd></div><div><dt>Publication</dt><dd>${esc(document.status)}</dd></div><div><dt>Last saved</dt><dd>${esc(kwDate(document.updatedAt))}</dd></div></dl></details>`:kwAlert('This creates a separate private draft. Existing references and published articles remain unchanged.')}<div id="kw-editor-status" class="kw-status">${editor.error?kwAlert(editor.error,true):''}${editor.message?kwAlert(editor.message):''}</div>${retained}<form id="kw-editor-form" class="card kw-form"><div class="card-body">${kwValueFields(editor.values,'kw-edit',{disabled:locked})}</div><div class="save-bar kw-actions"><span class="kw-note" id="kw-unsaved">${kwEditorDirty(editor)?'Unsaved local changes':'No unsaved changes'}</span><button class="btn primary" type="submit" ${locked?'disabled':''}>${document?'Save private draft':'Create private draft'}</button><button class="btn" id="kw-editor-cancel" type="button" ${locked?'disabled':''}>Cancel and discard local edits</button>${document?`<button class="btn" type="button" id="kw-publish-review" ${locked?'disabled':''}>Review publication</button>${document.status==='published'?`<button class="btn danger" type="button" id="kw-unpublish-review" ${locked?'disabled':''}>Review unpublishing</button>`:''}`:''}</div></form>${editor.pending?`<div class="kw-actions"><button class="btn primary" id="kw-editor-retry" ${editor.busy||editor.rejected?'disabled':''}>${editor.busy?'Waiting for exact receipt…':'Retry this exact request'}</button>${editor.rejected?'<button class="btn" id="kw-editor-reload">Discard rejected request and reload saved content</button>':''}<button class="btn" id="kw-editor-download">Download retained local text</button><span class="mono">Request ${esc(editor.pending.requestId)}</span></div>`:''}${kwReviewHTML(editor)}`);
  const textField = $('#kw-edit-content'); if (textField) textField.value = editor.values.content;
  kwVerbatim('kw-review-text',editor.review?.values.content||'');
  kwBindValues('kw-edit',editor.values,()=>{ if(locked)return;editor.review=null;editor.confirmed=false;editor.message='';const indicator=$('#kw-unsaved');if(indicator)indicator.textContent=kwEditorDirty(editor)?'Unsaved local changes':'No unsaved changes';const reviewButton=$('#kw-review-execute');if(reviewButton)reviewButton.disabled=true; });
  $('#kw-editor-form').onsubmit=event=>{event.preventDefault();void kwExecuteEditor(request,document?'save_draft':'create_draft');};
  $('#kw-editor-cancel').onclick=()=>{if(editor.pending||editor.busy)return;KW.editor=null;kwGo('manage');};
  for (const [id,intent] of [['kw-publish-review','publish'],['kw-unpublish-review','unpublish']]) { const button=$('#'+id);if(button)button.onclick=()=>kwBeginReview(request,intent); }
  if ($('#kw-review-confirm')) $('#kw-review-confirm').onchange=event=>{editor.confirmed=event.target.checked;$('#kw-review-execute').disabled=!editor.confirmed||!!editor.pending;};
  if ($('#kw-review-execute')) $('#kw-review-execute').onclick=()=>void kwExecuteEditor(request,editor.review?.intent);
  if ($('#kw-review-cancel')) $('#kw-review-cancel').onclick=()=>{if(editor.pending)return;editor.review=null;editor.confirmed=false;kwPaintEditor(request);};
  if ($('#kw-editor-retry')) $('#kw-editor-retry').onclick=()=>void kwExecuteEditor(request,editor.pending?.intent);
  if ($('#kw-editor-reload')) $('#kw-editor-reload').onclick=()=>{if(editor.busy||!editor.rejected)return;KW.editor=null;void renderKnowledgeWorkspace({...request,turn:undefined});};
  if ($('#kw-editor-download')) $('#kw-editor-download').onclick=()=>kwDownload('auapw-retained-guidance.txt',editor.values.content);
}
function kwBeginReview(request, intent) {
  const editor=KW.editor;if(!editor||editor.pending||editor.busy||!editor.document||!kwCanManage())return;
  try { const values=kwValues(intent==='unpublish'?editor.document.values:editor.values,true);editor.review={intent,version:editor.document.version,values};editor.confirmed=false;editor.error='';kwPaintEditor(request); }
  catch(error){editor.error=kwError(error);kwPaintEditor(request);}
}
async function kwExecuteEditor(request,intent) {
  const editor=KW.editor,owner=kwOwner();if(!editor||editor.busy||editor.rejected||!kwCanManage()||!owner)return;
  if(!editor.pending){
    try {
      if(!['create_draft','save_draft','publish','unpublish'].includes(intent))throw new Error('Choose an explicit draft or publication action.');
      if(['publish','unpublish'].includes(intent)&&(!editor.review||editor.review.intent!==intent||!editor.confirmed||editor.review.version!==editor.document?.version))throw new Error('Review and confirm the exact article before publication changes.');
      const values=kwValues(['publish','unpublish'].includes(intent)?editor.review.values:editor.values,true);
      if(intent==='publish'&&!kwSameValues(values,kwValues(editor.values,true)))throw new Error('The draft changed after review. Review the exact current content again.');
      const body={intent,requestId:crypto.randomUUID()};
      if(intent!=='create_draft'){if(!editor.document)throw new Error('Save a private draft before publication.');body.articleId=editor.document.id;body.expectedVersion=editor.document.version;}
      if(intent!=='unpublish')body.values=values;
      editor.pending=body;editor.error='';editor.message='';
    }catch(error){editor.error=kwError(error);kwPaintEditor(request);return;}
  }
  editor.busy=true;kwPaintEditor(request);
  try {
    const body=kwCopy(editor.pending),response=await api('/api/admin/knowledge',{method:'POST',body});
    if(kwOwner()!==owner||KW.editor!==editor)return;
    if(!kwReceipt(response,body))throw new Error('The server did not return the exact saved request, content and publication state. The outcome remains unconfirmed.');
    const doc=kwDocument(response.document);editor.document=doc;editor.values=kwCopy(doc.draft||doc.values);editor.initial=kwCopy(editor.values);editor.pending=null;editor.review=null;editor.confirmed=false;editor.message=response.message;editor.error='';editor.key='edit:'+doc.id;
    if(kwCurrent(request)&&request.params.get('edit')!==doc.id){editor.busy=false;kwGo('manage',{edit:doc.id});return;}
  }catch(error){if(kwHandleAccessDenial(error,request)||kwOwner()!==owner||KW.editor!==editor)return;editor.error=kwError(error);editor.rejected=[400,404,409,422].includes(error?.status);}
  finally{if(kwOwner()===owner&&KW.editor===editor){editor.busy=false;kwPaintEditor(request);}}
}

function kwSplitText(text,size=KW_LIMITS.section) {
  if(!Number.isSafeInteger(size)||size<2||size>KW_LIMITS.section)throw new Error('Choose a supported section size.');
  const sections=[];
  for(let start=0;start<text.length;){let end=Math.min(text.length,start+size);if(end<text.length){const newline=text.lastIndexOf('\n',end-1);if(newline>start+size*.7)end=newline+1;if(text[end-1]==='\r'&&text[end]==='\n')end--;const code=text.charCodeAt(end-1);if(code>=0xd800&&code<=0xdbff)end--;}sections.push(text.slice(start,end));start=end;}
  return sections;
}
async function kwHash(text){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),byte=>byte.toString(16).padStart(2,'0')).join('');}
async function kwPrepareFile(file,settings){
  if(!file||!Number.isSafeInteger(file.size)||file.size<1||file.size>KW_LIMITS.bytes)throw new Error('Choose a non-empty text file up to 1 MiB. Nothing was read or truncated.');
  if(!/\.(txt|md|csv|json)$/i.test(file.name))throw new Error('Use a UTF-8 .txt, .md, .csv or .json file. Export other document formats as complete UTF-8 text first.');
  const title=String(settings.title||'').trim();if(title.length<2||title.length>120)throw new Error('Use an upload title between 2 and 120 characters.');
  const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength!==file.size||bytes.byteLength>KW_LIMITS.bytes)throw new Error('The complete file size could not be verified. No partial upload was prepared.');
  let text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{throw new Error('The file is not valid UTF-8. No replacement characters were inserted.');}
  if(text.includes('\u0000'))throw new Error('The file contains a null character and may be binary. No characters were removed.');
  if(!text.trim())throw new Error('The document has no readable content.');
  const encoded=new TextEncoder().encode(text);if(encoded.length!==bytes.length||encoded.some((byte,i)=>byte!==bytes[i]))throw new Error('The original UTF-8 bytes could not be preserved. Nothing was uploaded.');
  const chunks=kwSplitText(text),sha256=await kwHash(text);
  if(chunks.length>KW_LIMITS.sections||chunks.join('')!==text)throw new Error('The whole document could not be prepared safely. No partial upload was started.');
  const sections=chunks.map((content,index)=>({requestId:crypto.randomUUID(),values:kwValues({...settings,title:chunks.length===1?title:`${title} · ${index+1}/${chunks.length}`,summary:`Verbatim upload. Section ${index+1} of ${chunks.length}. Review the full text and source before publication.`,content,sourceLabel:`Upload SHA-256 ${sha256} · section ${index+1}/${chunks.length}`},true)}));
  return {fileName:file.name,bytes:bytes.length,text,sha256,sections};
}
function kwUploadState(){return KW.upload ||= {settings:kwBlankValues(),file:null,plan:null,receipts:[],storageReady:false,preparing:false,busy:false,started:false,confirmed:false,verified:false,error:'',selectedSection:null};}
async function kwReadUpload(request){
  const upload=kwUploadState();upload.storageReady=false;
  const result=kwList(await api('/api/admin/knowledge?page=1'),1,true);if(!kwCurrent(request))return;
  upload.storageReady=result.storageReady;kwPaintUpload(request);
}
function kwUploadRows(upload){return upload.plan.sections.map((section,index)=>{const receipt=upload.receipts[index],label='Review complete upload section '+(index+1);const values=[`${index+1}/${upload.plan.sections.length}`,section.values.title,String(section.values.content.length),receipt?'Exact receipt verified':index===upload.receipts.length&&upload.started?'Awaiting exact acknowledgment':'Not sent',section.requestId];return `<tr>${values.map(value=>`<td><button class="kw-cell" type="button" data-kw-section="${index}" aria-label="${esc(label)}">${esc(value)}</button></td>`).join('')}<td>${receipt?`<button class="link-button" data-route="${kwRoute('manage',{edit:receipt.document.id})}">Open saved private draft</button>`:`<button class="kw-cell" type="button" data-kw-section="${index}">Review section text</button>`}</td></tr>`;}).join('');}
function kwPaintUpload(request){
  const upload=KW.upload;if(!upload||!kwCurrent(request))return;
  const plan=upload.plan,locked=!!plan||upload.preparing||!upload.storageReady;
  const selected=plan&&Number.isInteger(upload.selectedSection)?plan.sections[upload.selectedSection]:null;
  kwPage(request,'Upload complete knowledge text','Preserve every word, space and line break. Review the complete file, then save ordered private drafts with exact receipts.',`${!upload.storageReady?kwAlert('Guidance storage is not ready. Upload saves are unavailable.'):''}${upload.error?kwAlert(upload.error,true):''}<section class="card kw-form"><div class="card-body kw-space"><p class="kw-note">UTF-8 .txt, .md, .csv or .json · maximum 1 MiB · up to 128 ordered sections of 12,000 text units. CSV and JSON are retained literally. Nothing is summarized, skipped or published automatically.</p>${kwValueFields(upload.settings,'kw-upload',{upload:true,disabled:locked})}<label>Complete source file<input id="kw-upload-file" type="file" accept=".txt,.md,.csv,.json,text/plain,text/markdown,text/csv,application/json" ${locked?'disabled':''}></label><button class="btn primary" id="kw-upload-prepare" ${locked?'disabled':''}>${upload.preparing?'Reading complete file…':'Prepare and review complete file'}</button></div></section>${plan?`<section class="card"><div class="card-header"><h2>Complete original file</h2><span class="badge">${plan.sections.length} sections · ${plan.bytes.toLocaleString()} bytes</span></div><div class="card-body kw-space"><dl class="kw-meta"><div><dt>Original file</dt><dd>${esc(plan.fileName)}</dd></div><div><dt>Original SHA-256</dt><dd class="mono">${plan.sha256}</dd></div></dl><pre class="kw-pre" id="kw-upload-original">${esc(plan.text)}</pre><div class="kw-actions"><button class="btn" id="kw-upload-download">${icon('download')}Download exact original text</button>${!upload.started||upload.verified?'<button class="btn" id="kw-upload-reset">Discard prepared plan and choose another file</button>':''}</div><label class="kw-check"><input id="kw-upload-confirm" type="checkbox" ${upload.confirmed?'checked':''} ${upload.started?'disabled':''}>I reviewed the complete original file. Save every section as a private draft.</label><div class="kw-actions"><button class="btn primary" id="kw-upload-save" ${upload.busy||upload.verified||!upload.confirmed||!upload.storageReady?'disabled':''}>${upload.busy?'Saving and checking each section…':upload.started?'Retry / continue this exact upload':`Save all ${plan.sections.length} sections as private drafts`}</button><span role="status">${upload.receipts.length}/${plan.sections.length} exact acknowledgments${upload.verified?' · Complete text and SHA-256 verified':''}</span></div>${upload.started&&!upload.verified?kwAlert('Keep this tab open. Only acknowledged sections count as saved; the next attempt uses the same request ID and exact text. Later sections are never skipped.'):''}${upload.verified?kwAlert('All sections were acknowledged. Their saved content matches the complete original text and SHA-256. Publication remains a separate review action.'):''}</div><div class="table-wrap"><table><thead><tr><th>Section</th><th>Title</th><th>Text units</th><th>Receipt</th><th>Request ID</th><th>Open</th></tr></thead><tbody>${kwUploadRows(upload)}</tbody></table></div></section>${selected?`<section class="card"><div class="card-header"><h2>Complete section ${upload.selectedSection+1}</h2><span class="badge">Read only</span></div><div class="card-body kw-space">${kwMetadata(selected.values,[['Request ID',selected.requestId]])}<pre class="kw-pre" id="kw-upload-section">${esc(selected.values.content)}</pre></div></section>`:''}`:''}`);
  kwBindValues('kw-upload',upload.settings,()=>{});
  const input=$('#kw-upload-file');if(input)input.onchange=()=>{if(locked)return;upload.file=input.files?.[0]||null;upload.error='';};
  $('#kw-upload-prepare').onclick=()=>void kwPrepareUpload(request);
  if(!plan)return;
  kwVerbatim('kw-upload-original',plan.text);kwVerbatim('kw-upload-section',selected?.values.content||'');
  $('#kw-upload-download').onclick=()=>kwDownload(plan.fileName,plan.text);
  if($('#kw-upload-reset'))$('#kw-upload-reset').onclick=()=>{if(upload.busy||upload.started&&!upload.verified)return;KW.upload=null;void kwReadUpload(request);};
  $('#kw-upload-confirm').onchange=event=>{if(upload.started)return;upload.confirmed=event.target.checked;$('#kw-upload-save').disabled=!upload.confirmed||!upload.storageReady;};
  $('#kw-upload-save').onclick=()=>void kwSaveUpload(request);
  for(const button of document.querySelectorAll('[data-kw-section]'))button.onclick=()=>{upload.selectedSection=Number(button.dataset.kwSection);kwPaintUpload(request);$('#kw-upload-section')?.scrollIntoView({block:'nearest'});};
}
async function kwPrepareUpload(request){
  const upload=KW.upload,owner=kwOwner();if(!upload||upload.plan||upload.preparing||!upload.storageReady||!kwCanManage())return;
  upload.preparing=true;upload.error='';kwPaintUpload(request);
  try{const plan=await kwPrepareFile(upload.file,upload.settings);if(kwOwner()!==owner||KW.upload!==upload)return;upload.plan=plan;upload.confirmed=false;}
  catch(error){if(kwOwner()===owner&&KW.upload===upload)upload.error=kwError(error);}
  finally{if(kwOwner()===owner&&KW.upload===upload){upload.preparing=false;kwPaintUpload(request);}}
}
async function kwSaveUpload(request){
  const upload=KW.upload,owner=kwOwner();if(!upload?.plan||upload.busy||upload.verified||!upload.confirmed||!upload.storageReady||!kwCanManage()||!owner)return;
  upload.busy=true;upload.started=true;upload.error='';kwPaintUpload(request);
  try{
    for(let i=upload.receipts.length;i<upload.plan.sections.length;i++){
      if(kwOwner()!==owner||KW.upload!==upload||!kwCanManage())return;
      const section=upload.plan.sections[i],body={intent:'create_draft',requestId:section.requestId,values:kwCopy(section.values)};
      const result=await api('/api/admin/knowledge',{method:'POST',body});
      if(kwOwner()!==owner||KW.upload!==upload)return;
      if(!kwReceipt(result,body))throw new Error(`Section ${i+1} did not return an exact saved-text acknowledgment. No later section was sent.`);
      if(upload.receipts.some(receipt=>receipt.document.id===result.document.id))throw new Error('Two sections returned the same article ID. The upload stopped to protect the complete text.');
      upload.receipts.push(kwCopy(result));kwPaintUpload(request);
    }
    const saved=upload.receipts.map(receipt=>receipt.document.draft.content).join('');
    if(saved!==upload.plan.text||await kwHash(saved)!==upload.plan.sha256)throw new Error('The combined saved text could not be verified against the original SHA-256. Completion is not claimed.');
    upload.verified=true;
  }catch(error){if(kwHandleAccessDenial(error,request))return;if(kwOwner()===owner&&KW.upload===upload)upload.error=kwError(error);}
  finally{if(kwOwner()===owner&&KW.upload===upload){upload.busy=false;kwPaintUpload(request);}}
}
function kwDownload(name,text){const url=URL.createObjectURL(new Blob([new TextEncoder().encode(text)],{type:'text/plain;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=String(name).replace(/[\\/\u0000-\u001f]/g,'_');document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}

async function kwReadHistory(request){
  KW.history=null;KW.selectedRevision=null;
  const articleId=request.params.get('id')||null,page=Number(request.params.get('page')||1);
  if(articleId&&!KW_UUID.test(articleId)||!Number.isSafeInteger(page)||page<1||page>1000)throw new Error('Choose an exact saved article ID and a valid history page.');
  const params=new URLSearchParams({view:'history',page});if(articleId)params.set('id',articleId);
  const response=await api('/api/admin/knowledge?'+params);if(!kwCurrent(request))return;
  KW.history=kwHistory(response,articleId,page);kwPaintHistory(request);
}
function kwPaintHistory(request){
  const history=KW.history;if(!history||!kwCurrent(request))return;
  const selected=history.events.find(event=>event.id===KW.selectedRevision)||null;
  const rows=history.events.map(event=>{const values=[kwDate(event.createdAt),event.actor.name||event.actor.email||event.actor.id,event.intent.replaceAll('_',' '),event.document.values.title,event.articleId,event.nextVersion,event.document.status];return `<tr>${values.map(value=>`<td><button class="kw-cell" type="button" data-kw-revision="${esc(event.id)}" aria-label="Open full saved revision ${esc(event.id)}">${esc(value)}</button></td>`).join('')}</tr>`;}).join('');
  kwPage(request,'Full saved revision history','Read immutable recorded content, its author, exact version and timestamp. Viewing a revision never restores or republishes it.',`<section class="card"><form class="table-toolbar" id="kw-history-filter"><label>Exact article ID (optional)<input id="kw-history-id" value="${esc(history.articleId||'')}" maxlength="36" placeholder="All saved articles"></label><button class="btn" type="submit">Filter history</button></form>${rows?`<div class="table-wrap"><table><thead><tr>${['Saved time','Actor','Action','Title','Article ID','Version','Publication'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty"><strong>No saved revisions on this page</strong><p>Only successful recorded changes appear here.</p></div>'}${kwPager(request,history)}</section>${selected?kwRevisionDetail(selected):''}`);
  $('#kw-history-filter').onsubmit=event=>{event.preventDefault();kwGo('revisions',{id:$('#kw-history-id').value.trim(),page:1});};
  for(const button of document.querySelectorAll('[data-kw-revision]'))button.onclick=()=>{KW.selectedRevision=button.dataset.kwRevision;kwPaintHistory(request);$('#kw-revision-detail')?.scrollIntoView({block:'nearest'});};
  if(selected){kwVerbatim('kw-revision-values',selected.document.values.content);if(selected.document.draft)kwVerbatim('kw-revision-draft',selected.document.draft.content);}
}
function kwRevisionDetail(event){
  const doc=event.document;return `<section class="card" id="kw-revision-detail"><div class="card-header"><h2>Full immutable saved revision</h2><span class="badge">Read only</span></div><div class="card-body kw-space"><p class="kw-note">This is the exact recorded snapshot. IDs, author, versions, timestamps and content cannot be edited here.</p>${kwMetadata(doc.values,[['Article ID',event.articleId],['Event ID',event.id],['Author',event.actor.name||event.actor.email||event.actor.id],['Recorded account',event.actor.email],['Role',event.actor.role],['Action',event.intent],['Saved time',kwDate(event.createdAt)],['Previous version',event.previousVersion||'First recorded version'],['Saved version',event.nextVersion],['Publication',doc.status]])}<h3>${esc(doc.values.title)}</h3><p class="kw-note">${esc(doc.values.summary)}</p><h3>${doc.status==='published'?'Recorded published content':'Recorded document content'}</h3><pre class="kw-pre" id="kw-revision-values">${esc(doc.values.content)}</pre>${doc.draft?`<h3>Complete private draft at this revision</h3>${kwMetadata(doc.draft)}<strong>${esc(doc.draft.title)}</strong><p>${esc(doc.draft.summary)}</p><pre class="kw-pre" id="kw-revision-draft">${esc(doc.draft.content)}</pre>`:''}<button class="btn" data-route="${kwRoute('manage',{edit:doc.id})}">Open current document separately</button></div></section>`;
}

async function renderKnowledgeWorkspace(input){
  const raw=typeof input==='string'?{view:input}:input||{},owner=kwClaimOwner();
  const request={view:KW_VIEWS.includes(raw.view)?raw.view:'all',params:new URLSearchParams(raw.params||''),requestId:raw.requestId??S.request,owner,turn:++KW.turn};KW.request=request;
  if(!owner)return;
  if(S.meta.knowledge?.canRead!==true){request.denied=true;kwPage(request,'Knowledge unavailable','Your current account does not have knowledge access.',kwAlert('Sign in with an eligible AUAPW team account.',true));return;}
  if(['manage','upload','revisions'].includes(request.view)&&!kwCanManage()){request.denied=true;KW.editor=null;KW.upload=null;KW.history=null;KW.selectedRevision=null;kwPage(request,'Administrator access required','Published guidance remains available in your department’s collections.',kwAlert('Draft authoring, upload and saved revision history require administrator access.',true));return;}
  try{
    if(request.view==='manage')await kwReadManagement(request);
    else if(request.view==='upload')await kwReadUpload(request);
    else if(request.view==='revisions')await kwReadHistory(request);
    else await kwReadCollection(request);
  }catch(error){
    if(kwHandleAccessDenial(error,request))return;
    if(!kwCurrent(request))return;if(request.view==='revisions'){KW.history=null;KW.selectedRevision=null;}
    kwPage(request,'Knowledge view unavailable','No change is claimed. Use the exact saved request to recover an uncertain draft or upload.',kwAlert(kwError(error),true)+`<button class="btn" id="kw-read-retry">Retry this read</button>`);
    $('#kw-read-retry').onclick=()=>void renderKnowledgeWorkspace({...request,requestId:S.request});
  }
}
window.addEventListener('beforeunload',event=>{
  if(!kwOwner()||kwOwner()!==KW.owner)return;
  if(KW.editor&&(KW.editor.pending||kwEditorDirty(KW.editor))||KW.upload?.started&&!KW.upload.verified){event.preventDefault();event.returnValue='';}
});
