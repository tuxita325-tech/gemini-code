const http = require('http');
const fs = require('fs');
const path = require('path');

const KEY = process.env.GEMINI_API_KEY;
const PASSWORD = process.env.APP_PASSWORD;
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];

function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

// Protege o app com senha, para ninguém gastar a sua chave
function allowed(req) {
  const b64 = (req.headers.authorization || '').split(' ')[1] || '';
  const text = Buffer.from(b64, 'base64').toString();
  return text.slice(text.indexOf(':') + 1) === PASSWORD;
}

async function chat(req, res) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1e6) return json(res, 413, { error: 'Conversa grande demais. Recarregue a página.' });
  }
  const { model, message, contents } = JSON.parse(body);
  if (!MODELS.includes(model)) return json(res, 400, { error: 'Modelo não permitido.' });

  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: 'Você é o Gemini Code, um assistente de programação. Responda em português, de forma direta. Entregue código completo e funcional em blocos ``` com a linguagem indicada. Para páginas web, prefira um único arquivo HTML com CSS e JS juntos.' }] }, contents: contents || [{ role: 'user', parts: [{ text: message }] }] }),
    signal: AbortSignal.timeout(110000)
  });
  const data = await r.json();
  if (!r.ok) return json(res, r.status, { error: data.error?.message || 'Erro no Gemini.' });
  const text = (data.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
  json(res, 200, { text });
}

http.createServer(async (req, res) => {
  try {
    if (!PASSWORD) return json(res, 500, { error: 'Configure APP_PASSWORD no servidor.' });
    if (!allowed(req)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Gemini Code", charset="UTF-8"' });
      return res.end('Senha necessaria');
    }
    if (req.url === '/api/health') return json(res, 200, { configured: Boolean(KEY) });
    if (req.url === '/api/chat' && req.method === 'POST') return await chat(req, res);
    if (req.url === '/' || req.url === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
    }
    json(res, 404, { error: 'Não encontrado.' });
  } catch (e) {
    console.error(e.message);
    json(res, 500, { error: 'Falha no servidor. Veja os logs.' });
  }
}).listen(process.env.PORT || 3000, '0.0.0.0');
