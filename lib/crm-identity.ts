import 'server-only'
import type { CrmDataScope } from '@/lib/crm-sync-policy'

/** Explicit projections from the commerce schema actually used by this app.
 * Never read order tokens, payment credentials, private notes, or chat bodies. */
export const CRM_IDENTITY_CTES = `WITH crm_raw_records AS (
  SELECT 'order'::text AS record_type,o.id::text AS record_id,o.ordernumber AS label,
    o.customer_name AS name,o.customer_email AS email,o.customer_phone AS phone,NULL::text AS company,
    o.status,o.totalamount::numeric AS amount,coalesce(o.updatedat,o.createdat)::timestamptz AS activity_at,
    NULL::text AS parent_order_id,NULL::text AS manual_key
  FROM public.orders o
  UNION ALL
  SELECT 'quote',l.id::text,'Quote #'||l.id::text,l.full_name,l.email,l.phone,NULL::text,
    l.status,l.quote_amount::numeric,coalesce(l.updated_at,l.created_at)::timestamptz,NULL::text,NULL::text
  FROM public.leads l
  UNION ALL
  SELECT 'contact',c.id::text,c.name,c.name,c.email,c.phone,c.company,'contact',NULL::numeric,c.updated_at,NULL::text,c.contact_key
  FROM public.crm_contacts c
  UNION ALL
  SELECT 'chat',c.id::text,'Chat '||c.id,c.customer_name,c.customer_email,NULL::text,NULL::text,c.status,NULL::numeric,
    coalesce(c.last_message_at,c.created_at),NULL::text,NULL::text
  FROM public.chat_conversations c
  UNION ALL
  SELECT 'case',c.id::text,c.title,o.customer_name,o.customer_email,o.customer_phone,NULL::text,c.status,NULL::numeric,
    c.updated_at,c.order_id,NULL::text
  FROM public.order_ops_cases c JOIN public.orders o ON o.id=c.order_id
), crm_normalized AS (
  SELECT r.*,lower(trim(coalesce(r.email,''))) AS email_norm,
    regexp_replace(coalesce(r.phone,''),'[^0-9]','','g') AS phone_norm,
    cl.is_test,coalesce(cl.version,0) AS classification_version,coalesce(cl.reason,'') AS classification_reason,
    coalesce(parent_cl.is_test,FALSE) AS parent_is_test,
    (coalesce(cl.is_test,FALSE) OR coalesce(parent_cl.is_test,FALSE)) AS effective_is_test
  FROM crm_raw_records r
  LEFT JOIN public.crm_record_classifications cl ON cl.record_type=r.record_type AND cl.record_id=r.record_id
  LEFT JOIN public.crm_record_classifications parent_cl ON parent_cl.record_type='order' AND parent_cl.record_id=r.parent_order_id
), crm_bases AS (
  SELECT n.*,
    CASE WHEN manual_key IS NOT NULL THEN manual_key
      WHEN email_norm<>'' THEN 'email:'||md5(email_norm)
      WHEN phone_norm<>'' THEN 'phone:'||md5(phone_norm)
      WHEN parent_order_id IS NOT NULL THEN 'order:'||parent_order_id
      ELSE record_type||':'||record_id END AS base_contact_key,
    CASE WHEN length(email_norm) BETWEEN 3 AND 200 AND email_norm LIKE '%_@_%._%' AND email_norm NOT LIKE '% %' THEN email_norm ELSE '' END AS match_email,
    CASE WHEN length(phone_norm) BETWEEN 7 AND 20 THEN phone_norm ELSE '' END AS match_phone,
    md5(jsonb_build_array(record_type,record_id,name,email_norm,phone_norm,status,activity_at::text,parent_order_id,manual_key,effective_is_test)::text) AS source_fingerprint
  FROM crm_normalized n
), crm_email_groups AS (
  SELECT match_email,effective_is_test,count(*)::int AS record_count,
    count(DISTINCT base_contact_key) FILTER(WHERE record_type='contact')::int AS manual_count,
    min(base_contact_key) FILTER(WHERE record_type='contact') AS manual_key
  FROM crm_bases WHERE record_type IN ('order','quote','contact') AND match_email<>''
  GROUP BY match_email,effective_is_test
), crm_phone_groups AS (
  SELECT match_phone,effective_is_test,count(*)::int AS record_count,
    count(DISTINCT nullif(match_email,''))::int AS email_count,min(nullif(match_email,'')) AS single_email,
    count(DISTINCT base_contact_key) FILTER(WHERE record_type='contact')::int AS manual_count,
    min(base_contact_key) FILTER(WHERE record_type='contact') AS manual_key,
    md5(coalesce(string_agg(DISTINCT nullif(match_email,''),',' ORDER BY nullif(match_email,'')),'')) AS email_signature
  FROM crm_bases WHERE record_type IN ('order','quote','contact') AND match_phone<>''
  GROUP BY match_phone,effective_is_test
), crm_manual_email_groups AS (
  SELECT lower(trim(c.email)) AS match_email,coalesce(cl.is_test,FALSE) AS effective_is_test,
    count(DISTINCT c.contact_key)::int AS manual_count,min(c.contact_key) AS manual_key
  FROM public.crm_contacts c LEFT JOIN public.crm_record_classifications cl ON cl.record_type='contact' AND cl.record_id=c.id::text
  WHERE c.email IS NOT NULL AND trim(c.email)<>'' GROUP BY lower(trim(c.email)),coalesce(cl.is_test,FALSE)
), crm_facts AS (
  SELECT b.*,coalesce(eg.record_count,0) AS email_count,coalesce(pg.record_count,0) AS phone_count,
    coalesce(pg.email_count,0) AS phone_email_count,
    CASE WHEN b.record_type IN ('case','contact') THEN b.base_contact_key
      WHEN coalesce(pg.email_count,0)>1 AND b.match_phone<>'' THEN b.base_contact_key
      WHEN coalesce(eg.manual_count,0)>1 OR coalesce(pg.manual_count,0)>1 OR coalesce(bridge.manual_count,0)>1 THEN b.base_contact_key
      WHEN eg.manual_key IS NOT NULL AND pg.manual_key IS NOT NULL AND eg.manual_key<>pg.manual_key THEN b.base_contact_key
      WHEN bridge.manual_key IS NOT NULL AND pg.manual_key IS NOT NULL AND bridge.manual_key<>pg.manual_key THEN b.base_contact_key
      WHEN b.match_email<>'' THEN coalesce(eg.manual_key,CASE WHEN pg.email_count=1 THEN pg.manual_key END,'email:'||md5(b.match_email))
      WHEN b.match_phone<>'' AND pg.email_count=1 THEN coalesce(bridge.manual_key,pg.manual_key,'email:'||md5(pg.single_email))
      WHEN b.match_phone<>'' AND pg.email_count=0 AND pg.manual_count=1 THEN pg.manual_key
      ELSE b.base_contact_key END AS auto_contact_key,
    CASE WHEN b.record_type='case' THEN 'linked'
      WHEN coalesce(pg.email_count,0)>1 AND b.match_phone<>'' THEN 'ambiguous'
      WHEN coalesce(eg.manual_count,0)>1 OR coalesce(pg.manual_count,0)>1 OR coalesce(bridge.manual_count,0)>1 THEN 'ambiguous'
      WHEN eg.manual_key IS NOT NULL AND pg.manual_key IS NOT NULL AND eg.manual_key<>pg.manual_key THEN 'ambiguous'
      WHEN bridge.manual_key IS NOT NULL AND pg.manual_key IS NOT NULL AND bridge.manual_key<>pg.manual_key THEN 'ambiguous'
      WHEN b.match_email<>'' AND (coalesce(eg.record_count,0)>1 OR (b.record_type='chat' AND coalesce(eg.record_count,0)>0)) THEN 'linked'
      WHEN b.match_email='' AND b.match_phone<>'' AND coalesce(pg.record_count,0)>1 THEN 'linked'
      ELSE 'standalone' END AS auto_status,
    CASE WHEN b.record_type='case' THEN 'authoritative_order'
      WHEN b.match_email<>'' THEN 'exact_email'
      WHEN b.match_phone<>'' THEN 'exact_phone' ELSE 'standalone' END AS auto_method,
    CASE WHEN coalesce(eg.manual_count,0)=0 AND coalesce(pg.manual_count,0)=0 AND coalesce(bridge.manual_count,0)=0
      THEN md5(jsonb_build_array(b.source_fingerprint,coalesce(eg.record_count,0),coalesce(pg.record_count,0),coalesce(pg.email_signature,''))::text)
      ELSE md5(jsonb_build_array(b.source_fingerprint,coalesce(eg.record_count,0),coalesce(pg.record_count,0),coalesce(pg.email_signature,''),
        coalesce(eg.manual_count,0),eg.manual_key,coalesce(pg.manual_count,0),pg.manual_key,coalesce(bridge.manual_count,0),bridge.manual_key)::text)
      END AS match_fingerprint
  FROM crm_bases b
  LEFT JOIN crm_email_groups eg ON eg.match_email=b.match_email AND eg.effective_is_test=b.effective_is_test
  LEFT JOIN crm_phone_groups pg ON pg.match_phone=b.match_phone AND pg.effective_is_test=b.effective_is_test
  LEFT JOIN crm_manual_email_groups bridge ON bridge.match_email=pg.single_email AND bridge.effective_is_test=b.effective_is_test
), crm_noncase_joined AS (
  SELECT f.*,s.contact_key AS saved_contact_key,s.related_order_id AS saved_order_id,s.match_status AS saved_status,
    s.match_method AS saved_method,s.reason_codes,s.reviewed,coalesce(s.version,0) AS sync_version,
    (s.source_fingerprint=f.source_fingerprint AND s.match_fingerprint=f.match_fingerprint) AS fresh
  FROM crm_facts f LEFT JOIN public.crm_sync_records s ON s.record_type=f.record_type AND s.record_id=f.record_id
  WHERE f.record_type<>'case'
), crm_noncase_resolved AS (
  SELECT j.*,CASE WHEN coalesce(j.fresh,FALSE) AND (j.saved_order_id IS NULL OR (target.record_id IS NOT NULL AND target.effective_is_test=j.effective_is_test AND (CASE WHEN coalesce(target.fresh,FALSE) THEN target.saved_contact_key ELSE target.base_contact_key END)=j.saved_contact_key)) THEN j.saved_contact_key ELSE j.base_contact_key END AS effective_contact_key,
    CASE WHEN j.sync_version=0 THEN 'unreviewed' WHEN NOT coalesce(j.fresh,FALSE) OR NOT (j.saved_order_id IS NULL OR (target.record_id IS NOT NULL AND target.effective_is_test=j.effective_is_test AND (CASE WHEN coalesce(target.fresh,FALSE) THEN target.saved_contact_key ELSE target.base_contact_key END)=j.saved_contact_key)) THEN 'stale' ELSE j.saved_status END AS match_status,
    CASE WHEN coalesce(j.fresh,FALSE) AND (j.saved_order_id IS NULL OR (target.record_id IS NOT NULL AND target.effective_is_test=j.effective_is_test AND (CASE WHEN coalesce(target.fresh,FALSE) THEN target.saved_contact_key ELSE target.base_contact_key END)=j.saved_contact_key)) THEN j.saved_order_id ELSE NULL::text END AS related_order_id
  FROM crm_noncase_joined j LEFT JOIN crm_noncase_joined target ON target.record_type='order' AND target.record_id=j.saved_order_id
), crm_case_facts AS (
  SELECT f.record_type,f.record_id,f.label,f.name,f.email,f.phone,f.company,f.status,f.amount,f.activity_at,f.parent_order_id,f.manual_key,
    f.email_norm,f.phone_norm,f.is_test,f.classification_version,f.classification_reason,f.parent_is_test,f.effective_is_test,
    f.base_contact_key,f.match_email,f.match_phone,f.source_fingerprint,f.email_count,f.phone_count,f.phone_email_count,
    p.effective_contact_key AS auto_contact_key,'linked'::text AS auto_status,'authoritative_order'::text AS auto_method,
    md5(jsonb_build_array(f.match_fingerprint,p.source_fingerprint,p.match_fingerprint,p.effective_contact_key)::text) AS match_fingerprint
  FROM crm_facts f JOIN crm_noncase_resolved p ON p.record_type='order' AND p.record_id=f.parent_order_id WHERE f.record_type='case'
), crm_case_joined AS (
  SELECT f.*,s.contact_key AS saved_contact_key,s.related_order_id AS saved_order_id,s.match_status AS saved_status,
    s.match_method AS saved_method,s.reason_codes,s.reviewed,coalesce(s.version,0) AS sync_version,
    (s.source_fingerprint=f.source_fingerprint AND s.match_fingerprint=f.match_fingerprint) AS fresh
  FROM crm_case_facts f LEFT JOIN public.crm_sync_records s ON s.record_type=f.record_type AND s.record_id=f.record_id
), crm_case_resolved AS (
  SELECT j.*,CASE WHEN coalesce(fresh,FALSE) THEN saved_contact_key ELSE base_contact_key END AS effective_contact_key,
    CASE WHEN sync_version=0 THEN 'unreviewed' WHEN NOT coalesce(fresh,FALSE) THEN 'stale' ELSE saved_status END AS match_status,
    parent_order_id AS related_order_id FROM crm_case_joined j
), crm_identity_records AS (
  SELECT * FROM crm_noncase_resolved UNION ALL SELECT * FROM crm_case_resolved
)`

/** Scope is an allowlisted enum, never a SQL fragment supplied by a browser. */
export function crmScopeSql(alias: string, scope: CrmDataScope = 'operational') {
  if (!/^[a-z_]+$/.test(alias)) throw new Error('Invalid internal CRM alias')
  if (scope === 'test') return `${alias}.effective_is_test=TRUE`
  if (scope === 'unreviewed') return `${alias}.is_test IS NULL AND ${alias}.parent_is_test=FALSE`
  if (scope === 'all') return 'TRUE'
  return `${alias}.effective_is_test=FALSE`
}

/** Effective links are used only while both source and identity evidence match.
 * Alias reads retain old notes/tasks after a unique phone-to-email association. */
export function crmContactCtes(scope: CrmDataScope = 'operational') {
  return `${CRM_IDENTITY_CTES}, source_contacts AS (
    SELECT CASE WHEN r.record_type='contact' THEN 'manual' ELSE r.record_type END AS source_type,r.record_id AS source_id,
      r.effective_contact_key AS contact_key,r.base_contact_key AS original_contact_key,
      r.name,r.email,r.phone,r.company,r.status,r.amount,r.activity_at,r.is_test,r.effective_is_test
    FROM crm_identity_records r WHERE r.record_type IN ('order','quote','contact') AND (${crmScopeSql('r', scope)})
  ), contact_aliases AS (
    SELECT original_contact_key,min(contact_key) AS canonical_key FROM source_contacts GROUP BY original_contact_key HAVING count(DISTINCT contact_key)=1
  ), contacts AS (
    SELECT contact_key,coalesce(max(name) FILTER(WHERE source_type='manual'),max(name),'Unnamed source contact') AS name,
      coalesce(max(email) FILTER(WHERE source_type='manual'),max(email)) AS email,
      coalesce(max(phone) FILTER(WHERE source_type='manual'),max(phone)) AS phone,max(company) AS company,
      bool_or(source_type='manual') AS manual,count(*) FILTER(WHERE source_type='order')::int AS orders_count,
      CASE WHEN count(*) FILTER(WHERE source_type='manual')=1 THEN min(source_id) FILTER(WHERE source_type='manual') ELSE NULL::text END AS manual_id,
      count(*) FILTER(WHERE source_type='quote')::int AS leads_count,
      coalesce(sum(amount) FILTER(WHERE source_type='order' AND status IN ('paid','shipped','delivered')),0) AS paid_total,
      max(activity_at) AS last_activity
    FROM source_contacts GROUP BY contact_key
  ), crm_alias_owners AS (
    SELECT keys.canonical_key AS contact_key,
      coalesce(max(a.staff_id) FILTER(WHERE a.contact_key=keys.canonical_key),
        CASE WHEN count(DISTINCT a.staff_id)=1 THEN min(a.staff_id) ELSE NULL::text END) AS staff_id
    FROM (SELECT original_contact_key,canonical_key FROM contact_aliases UNION SELECT contact_key,contact_key FROM contacts) keys
    LEFT JOIN public.crm_contact_assignments a ON a.contact_key=keys.original_contact_key GROUP BY keys.canonical_key
  ), scoped_tasks AS (
    SELECT t.*,coalesce(a.canonical_key,t.contact_key) AS canonical_contact_key FROM public.crm_tasks t
    LEFT JOIN contact_aliases a ON a.original_contact_key=t.contact_key
    LEFT JOIN public.crm_record_classifications cl ON cl.record_type=t.source_type AND cl.record_id=t.source_id
    LEFT JOIN public.crm_contacts mc ON mc.contact_key=t.contact_key AND t.source_type IS NULL
    LEFT JOIN public.crm_record_classifications mcl ON mcl.record_type='contact' AND mcl.record_id=mc.id::text
    WHERE ${scope === 'all' ? 'TRUE' : scope === 'test' ? 'coalesce(cl.is_test,mcl.is_test,FALSE)=TRUE' : scope === 'unreviewed' ? 'coalesce(cl.is_test,mcl.is_test) IS NULL' : 'coalesce(cl.is_test,mcl.is_test,FALSE)=FALSE'}
  )`
}
