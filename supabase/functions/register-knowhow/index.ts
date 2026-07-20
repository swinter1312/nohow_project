const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type KnowhowRequest = {
  title?: string;
  category?: { primary?: string; secondary?: string };
  tags?: string[];
  content?: { 상황?: string; 원인?: string; 조치?: string; 주의사항?: string };
};

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' } });
}

function requireText(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}을(를) 입력해 주세요.`);
  return value.trim();
}

function validate(body: KnowhowRequest) {
  const tags = Array.isArray(body.tags) ? body.tags.map(tag => String(tag).trim()).filter(Boolean).slice(0, 12) : [];
  if (!tags.length) throw new Error('태그를 하나 이상 입력해 주세요.');
  return {
    title: requireText(body.title, '노하우 제목'),
    category: { primary: requireText(body.category?.primary, '1차 분류'), secondary: requireText(body.category?.secondary, '세부 분류') },
    tags,
    content: {
      상황: requireText(body.content?.상황, '상황'),
      원인: requireText(body.content?.원인, '원인'),
      조치: requireText(body.content?.조치, '조치'),
      주의사항: requireText(body.content?.주의사항, '주의사항'),
    },
  };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response({ error: '허용되지 않은 요청입니다.' }, 405);
  try {
    const rawBody = await req.text();
    if (rawBody.length > 32000) return response({ error: '요청이 너무 큽니다.' }, 413);
    const body = validate(JSON.parse(rawBody || '{}'));
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) return response({ error: 'Supabase 함수 환경변수를 확인해 주세요.' }, 500);

    const record = {
      knowhow_id: `KH-${new Date().getFullYear()}-${crypto.randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
      ...body,
      source: { input_type: 'manual' },
      review: { status: 'pending_review' },
    };
    const saved = await fetch(`${supabaseUrl}/rest/v1/knowhow`, {
      method: 'POST',
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(record),
    });
    const result = await saved.json().catch(() => null);
    if (!saved.ok) return response({ error: result?.message || result?.hint || '데이터베이스에 저장하지 못했습니다.' }, 502);
    return response({ knowhow_id: result?.[0]?.knowhow_id || record.knowhow_id, review_status: 'pending_review' }, 201);
  } catch (error) {
    return response({ error: error instanceof Error ? error.message : '노하우를 등록하지 못했습니다.' }, 400);
  }
});
