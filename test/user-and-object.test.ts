import { describe, expect, it } from 'vitest';
import { RouterApiError, RouterError, RouterObjectError, createRouter, imagePart, pdfPart } from '../src/index.js';
import { json, mockFetch, sse, type Responder } from './helpers.js';

const HEADER = 'x-adalink-user-token';
const messages = [{ role: 'user' as const, content: 'oi' }];

function completion(content: string | null, finish_reason = 'stop') {
  return { id: 'c', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason }] };
}

function routerWith(responder: Responder) {
  const { fetch, calls } = mockFetch(responder);
  return { router: createRouter({ apiKey: 'chave-do-app', baseUrl: 'https://gateway.example.com', fetch }), calls };
}

describe('pessoa logada', () => {
  it('envia o login junto da chave do aplicativo e não o repete na chamada seguinte', async () => {
    const { router, calls } = routerWith(() => json(completion('olá')));
    await router.chat.completions.create({ model: 'm', messages }, { userToken: ' jwt-da-ana ' });
    await router.chat.completions.create({ model: 'm', messages });
    expect(calls[0]?.headers).toMatchObject({ [HEADER]: 'jwt-da-ana', authorization: 'Bearer chave-do-app' });
    expect(calls[1]?.headers).not.toHaveProperty(HEADER);
  });

  it('envia o login também em stream e no formato Anthropic', async () => {
    const { router, calls } = routerWith(() => sse(['data: [DONE]\n\n']));
    await router.chat.completions.create({ model: 'm', messages, stream: true }, { userToken: 'jwt' });
    await router.messages.create({ model: 'm', messages, max_tokens: 1, stream: true }, { userToken: 'jwt' });
    expect(calls.map((call) => call.headers[HEADER])).toEqual(['jwt', 'jwt']);
  });

  it.each(['', '   ', undefined])('recusa login vazio (%j) sem chamar o Router', async (userToken) => {
    const { router, calls } = routerWith(() => json(completion('olá')));
    await expect(router.chat.completions.create({ model: 'm', messages }, { userToken })).rejects.toThrow(/userToken vazio/);
    await expect(router.userTokens.create(userToken as string)).rejects.toBeInstanceOf(RouterError);
    expect(calls).toHaveLength(0);
  });

  it('troca o JWT pelo token curto', async () => {
    const issued = { token: 'rut_exemplo', expiresIn: 3600, expiresAt: '2026-12-29T18:00:00.000Z' };
    const { router, calls } = routerWith(() => json(issued, { status: 201 }));
    await expect(router.userTokens.create('jwt')).resolves.toMatchObject(issued);
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'https://gateway.example.com/v1/router/user-token', headers: { [HEADER]: 'jwt' } });
  });

  it('entrega a recusa do Router quando a chave é de aplicação comum', async () => {
    const { router } = routerWith(() => json({ error: { code: 'permission_denied', message: 'Esta chave não pode agir em nome de outra pessoa.' } }, { status: 403 }));
    const failure = router.chat.completions.create({ model: 'm', messages }, { userToken: 'jwt' });
    await expect(failure).rejects.toBeInstanceOf(RouterApiError);
    await expect(failure).rejects.toMatchObject({ status: 403, code: 'permission_denied' });
  });
});

describe('createObject', () => {
  const request = { model: 'm', messages, name: 'doc', schema: { type: 'object' } };

  it('pede json_schema e devolve o objeto lido, com o login da pessoa', async () => {
    const { router, calls } = routerWith(() => json(completion('{"dia":3}'), { headers: { 'x-request-id': 'req-1' } }));
    const result = await router.chat.completions.createObject<{ dia: number }>({ ...request, strict: true }, { userToken: 'jwt' });
    expect(result.data).toEqual({ dia: 3 });
    expect(result.meta.requestId).toBe('req-1');
    expect(calls[0]?.headers[HEADER]).toBe('jwt');
    expect(calls[0]?.body).toEqual({
      model: 'm',
      messages,
      response_format: { type: 'json_schema', json_schema: { name: 'doc', schema: { type: 'object' }, strict: true } },
    });
  });

  it.each([
    ['truncated', '{"dia":', 'length'],
    ['content_filter', '{}', 'content_filter'],
    ['invalid_json', 'não sei', 'stop'],
    ['invalid_json', null, 'stop'],
  ])('vira erro %s em vez de dado parcial', async (code, content, reason) => {
    const { router } = routerWith(() => json(completion(content, reason), { headers: { 'x-request-id': 'req-2' } }));
    const failure = router.chat.completions.createObject(request);
    await expect(failure).rejects.toBeInstanceOf(RouterObjectError);
    await expect(failure).rejects.toMatchObject({ code, requestId: 'req-2' });
  });
});

describe('partes de arquivo', () => {
  it('monta PDF e imagem em base64, inclusive arquivo grande', () => {
    const big = new Uint8Array(100_000).fill(65);
    const part = pdfPart(big, 'a.pdf');
    expect(part.file.filename).toBe('a.pdf');
    expect(Buffer.from(part.file.file_data.split(',')[1] ?? '', 'base64')).toEqual(Buffer.from(big));
    expect(pdfPart(new Uint8Array([65]).buffer).file).toEqual({ file_data: 'data:application/pdf;base64,QQ==' });
    expect(imagePart({ data: new Uint8Array([65]), contentType: 'image/png' }).image_url.url).toBe('data:image/png;base64,QQ==');
    expect(imagePart('https://exemplo.com/a.png').image_url.url).toBe('https://exemplo.com/a.png');
  });
});
