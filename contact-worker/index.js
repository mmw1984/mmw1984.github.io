const SUBJECTS = { collab: '合作 / project', school: '學校 / 學生會', other: '其他' };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function corsHeaders(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
    const headers = {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
    };
    if (allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    return headers;
}

function json(body, status, request, env) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(request, env) },
    });
}

export default {
    async fetch(request, env) {
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders(request, env) });
        }
        if (request.method !== 'POST') {
            return json({ ok: false, error: 'method_not_allowed' }, 405, request, env);
        }

        let data;
        try {
            data = await request.json();
        } catch {
            return json({ ok: false, error: 'bad_request' }, 400, request, env);
        }

        const clean = v => (typeof v === 'string' ? v.trim() : '');
        const name = clean(data.name);
        const email = clean(data.email);
        const subject = clean(data.subject);
        const message = clean(data.message);

        // Honeypot — bots fill the hidden "company" field. Pretend success.
        if (clean(data.company)) return json({ ok: true }, 200, request, env);

        const valid =
            name.length > 0 && name.length <= 100 &&
            EMAIL_RE.test(email) && email.length <= 254 &&
            subject in SUBJECTS &&
            message.length > 0 && message.length <= 5000;
        if (!valid) return json({ ok: false, error: 'invalid' }, 422, request, env);

        if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
            console.error('Telegram secrets not configured');
            return json({ ok: false, error: 'not_configured' }, 500, request, env);
        }

        const text = [
            '📬 新訊息 — mmw1984.com',
            `名稱：${name}`,
            `電郵：${email}`,
            `主旨：${SUBJECTS[subject]}`,
            '',
            message,
        ].join('\n');

        const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: env.TELEGRAM_CHAT_ID,
                text,
                disable_web_page_preview: true,
            }),
        });

        if (!res.ok) {
            console.error('Telegram error', res.status, await res.text());
            return json({ ok: false, error: 'send_failed' }, 502, request, env);
        }
        return json({ ok: true }, 200, request, env);
    },
};
