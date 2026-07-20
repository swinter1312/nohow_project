const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Knowhow = {
  knowhow_id: string;
  title: string;
  category: { primary?: string; secondary?: string };
  tags: string[];
  content: { 상황?: string; 원인?: string; 조치?: string; 주의사항?: string };
  source?: { display_name?: string; experience_years?: number };
  review?: { status?: string };
};

const answerSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    title: { type: 'string' }, safety_message: { type: 'string' }, situation: { type: 'string' },
    causes: { type: 'array', items: { type: 'string' } }, steps: { type: 'array', items: { type: 'string' } }, precautions: { type: 'array', items: { type: 'string' } },
    need_more_information: { type: 'boolean' }, follow_up_questions: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'safety_message', 'situation', 'causes', 'steps', 'precautions', 'need_more_information', 'follow_up_questions'],
};

function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' } }); }
function noEvidence() { return { mode: 'database', source: null, title: '승인된 관련 노하우를 찾지 못했어요.', safety_message: '위험 신호가 있으면 작업을 중지하고 현장 안전 기준과 담당자 지시를 먼저 확인하세요.', situation: '현재 승인된 노하우만으로는 안전한 조치 순서를 제시하기 어렵습니다.', causes: ['근거가 부족해 원인을 추정하지 않습니다.'], steps: [], precautions: ['보호 설정값을 임의로 변경하거나 전원이 인가된 상태에서 점검하지 마세요.'], need_more_information: true, follow_up_questions: ['설비명 또는 설비 코드가 무엇인가요?', '표시된 오류 코드와 발생 시점이 있나요?', '직전에 수행한 작업 또는 변경 사항이 있나요?'] }; }
function sourceOf(knowhow: Knowhow) { return { knowhow_id: knowhow.knowhow_id, title: knowhow.title, author: knowhow.source?.display_name || '승인된 현장 노하우', reviewed_at: knowhow.review?.status || 'approved' }; }
function score(question: string, knowhow: Knowhow) { const haystack = `${knowhow.title} ${knowhow.tags?.join(' ')} ${JSON.stringify(knowhow.category)}`.toLowerCase(); return question.toLowerCase().split(/\s+/).filter(word => word.length > 1 && haystack.includes(word)).length; }
function databaseAnswer(knowhow: Knowhow) { return { mode: 'database', source: sourceOf(knowhow), title: knowhow.title, safety_message: knowhow.content.주의사항 || '현장 안전 기준을 먼저 확인하세요.', situation: knowhow.content.상황 || '', causes: [knowhow.content.원인 || '원인 정보가 없습니다.'], steps: knowhow.content.조치 ? knowhow.content.조치.split(/\.\s*/).filter(Boolean) : [], precautions: knowhow.content.주의사항 ? [knowhow.content.주의사항] : [], need_more_information: false, follow_up_questions: [] }; }

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: '허용되지 않은 요청입니다.' }, 405);
  try {
    const { question, skillLevel = '기본' } = await req.json();
    if (typeof question !== 'string' || !question.trim()) return json({ error: '질문을 입력해 주세요.' }, 400);
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) return json({ error: 'Supabase 함수 환경변수를 확인해 주세요.' }, 500);
    const databaseUrl = new URL(`${supabaseUrl}/rest/v1/knowhow`);
    databaseUrl.searchParams.set('select', 'knowhow_id,title,category,tags,content,source,review');
    databaseUrl.searchParams.set('review->>status', 'eq.approved');
    databaseUrl.searchParams.set('limit', '50');
    const dbResponse = await fetch(databaseUrl, { headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` } });
    const records = await dbResponse.json().catch(() => null) as Knowhow[] | null;
    if (!dbResponse.ok) return json({ error: '승인된 노하우를 조회하지 못했습니다.' }, 502);
    const ranked = (records || []).map(knowhow => ({ knowhow, score: score(question, knowhow) })).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 5).map(item => item.knowhow);
    if (!ranked.length) return json(noEvidence());
    const openaiKey = Deno.env.get('OPENAI_API_KEY');
    if (!openaiKey) return json(databaseAnswer(ranked[0]));
    const aiResponse = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', headers: { Authorization: `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-5.4-nano', store: false, reasoning: { effort: 'low' }, input: [
        { role: 'system', content: `당신은 현장선배 Q&A 서비스입니다. 제공된 approved_knowhow만 근거로 한국어 답변을 작성하세요. 근거에 없는 수치, 설정값, 조치 방법을 만들지 마세요. 반드시 상황·원인·조치·주의사항 구조를 지키세요. 위험이 있으면 작업 중지와 현장 안전 기준 확인을 safety_message에 먼저 쓰세요. 근거가 부족하면 조치를 추정하지 말고 need_more_information을 true로 두세요. 사용자의 숙련도는 ${skillLevel}입니다.` },
        { role: 'user', content: JSON.stringify({ question, approved_knowhow: ranked }) },
      ], text: { format: { type: 'json_schema', name: 'field_knowhow_answer', strict: true, schema: answerSchema } } }),
    });
    const aiPayload = await aiResponse.json();
    if (!aiResponse.ok) return json({ error: aiPayload.error?.message || 'OpenAI 답변 생성에 실패했습니다.' }, 502);
    const structured = JSON.parse(aiPayload.output_text);
    return json({ ...structured, mode: 'openai', source: sourceOf(ranked[0]) });
  } catch (error) { return json({ error: error instanceof Error ? error.message : '현장 질문을 처리하지 못했습니다.' }, 400); }
});
