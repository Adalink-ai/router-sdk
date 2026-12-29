/**
 * Atalhos de conteúdo do chat: PDF e imagem na mensagem e resposta em objeto.
 */
import { RouterError } from './errors.js';
import type { ResponseMeta } from './meta.js';
import type { ChatCompletion, ChatCompletionRequest, ChatFilePart, ChatImagePart } from './types.js';

/** Corpo de `chat.completions.createObject`: o do chat, com o schema no lugar de `response_format`. */
export interface ChatObjectRequest
  extends Omit<ChatCompletionRequest, 'response_format' | 'stream' | 'stream_options' | 'tools' | 'tool_choice'> {
  /** Nome do formato: letras, números, `_` ou `-`. */
  name: string;
  /** JSON Schema do objeto esperado. */
  schema: Record<string, unknown>;
  /** Pede ao provedor que siga o schema à risca, quando ele oferece isso. */
  strict?: boolean;
}

export interface ChatObjectResult<T> {
  /** Objeto lido do JSON da resposta. O tipo é uma promessa sua: valide antes de gravar. */
  data: T;
  completion: ChatCompletion;
  meta: ResponseMeta;
}

/** A resposta terminou sem um JSON completo: cortada, filtrada ou ilegível. */
export class RouterObjectError extends RouterError {
  readonly code: 'truncated' | 'content_filter' | 'invalid_json';
  /** Id de correlação da chamada. Informe-o ao suporte. */
  readonly requestId?: string;

  constructor(code: RouterObjectError['code'], message: string, options: { requestId?: string; cause?: unknown } = {}) {
    super(message, { cause: options.cause });
    this.code = code;
    this.requestId = options.requestId;
  }
}

export function toObjectBody(request: ChatObjectRequest): ChatCompletionRequest & { stream?: false } {
  const { name, schema, strict, ...rest } = request;
  return {
    ...rest,
    response_format: { type: 'json_schema', json_schema: { name, schema, ...(strict === undefined ? {} : { strict }) } },
  };
}

export function readObject<T>(completion: ChatCompletion, meta: ResponseMeta): ChatObjectResult<T> {
  const { requestId } = meta;
  const choice = completion.choices[0];
  if (choice?.finish_reason === 'length') {
    throw new RouterObjectError('truncated', 'A resposta foi cortada antes de o JSON terminar: aumente max_tokens.', { requestId });
  }
  if (choice?.finish_reason === 'content_filter') {
    throw new RouterObjectError('content_filter', 'O provedor filtrou a resposta.', { requestId });
  }
  try {
    return { data: JSON.parse(choice?.message.content ?? '') as T, completion, meta };
  } catch (cause) {
    throw new RouterObjectError('invalid_json', 'A resposta não é um JSON válido.', { requestId, cause });
  }
}

function toBase64(data: Uint8Array | ArrayBuffer): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let binary = '';
  // Em blocos: espalhar o arquivo inteiro num só fromCharCode estoura a pilha.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Parte de PDF para uma mensagem `user`. O Router recebe os bytes: `file_id` não é aceito. */
export function pdfPart(data: Uint8Array | ArrayBuffer, filename?: string): ChatFilePart {
  return {
    type: 'file',
    file: { ...(filename ? { filename } : {}), file_data: `data:application/pdf;base64,${toBase64(data)}` },
  };
}

/** Parte de imagem a partir dos bytes (`contentType`, por exemplo `image/png`) ou de uma URL `https://`. */
export function imagePart(source: string | { data: Uint8Array | ArrayBuffer; contentType: string }): ChatImagePart {
  const url = typeof source === 'string' ? source : `data:${source.contentType};base64,${toBase64(source.data)}`;
  return { type: 'image_url', image_url: { url } };
}
