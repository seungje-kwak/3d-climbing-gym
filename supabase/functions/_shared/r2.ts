// Cloudflare R2 (S3 호환 API). 키는 서버 함수 환경 변수에만 있음 (FR-24, 7.4절)
//  R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_BUCKET, R2_PRIVATE_BUCKET
// 브라우저는 여기서 만든 짧게 유효한 서명 주소로만 올리고(PUT), 나만 보기 파일을 받음(GET)
import { AwsClient } from 'npm:aws4fetch@1.0.20';

export type Bucket = 'public' | 'private';

const env = (k: string) => {
  const v = Deno.env.get(k);
  if (!v) throw new Error(`${k} 환경 변수가 없어요`);
  return v;
};

let client: AwsClient | null = null;
const r2 = () =>
  (client ??= new AwsClient({
    accessKeyId: env('R2_ACCESS_KEY_ID'),
    secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
    service: 's3',
    region: 'auto',
  }));

const bucketName = (b: Bucket) => env(b === 'public' ? 'R2_PUBLIC_BUCKET' : 'R2_PRIVATE_BUCKET');
const objectUrl = (b: Bucket, key: string) => `https://${env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com/${bucketName(b)}/${key}`;

async function presign(method: 'PUT' | 'GET', url: string, expiresSec: number): Promise<string> {
  const u = new URL(url);
  u.searchParams.set('X-Amz-Expires', String(expiresSec));
  const signed = await r2().sign(new Request(u, { method }), { aws: { signQuery: true } });
  return signed.url;
}

async function call(method: string, url: string, init: { body?: string; headers?: Record<string, string> } = {}): Promise<Response> {
  const res = await r2().fetch(url, { method, body: init.body, headers: init.headers });
  if (!res.ok && res.status !== 404) throw new Error(`R2 ${method} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

export const storage = {
  /** 한 번에 올리는 PUT 주소 */
  putUrl: (b: Bucket, key: string, expiresSec: number) => presign('PUT', objectUrl(b, key), expiresSec),
  /** 나만 보기 파일을 받는 GET 주소 */
  getUrl: (b: Bucket, key: string, expiresSec: number) => presign('GET', objectUrl(b, key), expiresSec),

  async createMultipart(b: Bucket, key: string, contentType: string): Promise<string> {
    const res = await call('POST', `${objectUrl(b, key)}?uploads`, { headers: { 'Content-Type': contentType } });
    const id = /<UploadId>([^<]+)<\/UploadId>/.exec(await res.text())?.[1];
    if (!id) throw new Error('R2가 업로드 id를 주지 않았어요');
    return id;
  },
  partUrl: (b: Bucket, key: string, uploadId: string, partNumber: number, expiresSec: number) =>
    presign('PUT', `${objectUrl(b, key)}?partNumber=${partNumber}&uploadId=${encodeURIComponent(uploadId)}`, expiresSec),

  async completeMultipart(b: Bucket, key: string, uploadId: string, parts: { partNumber: number; etag: string }[]) {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const body =
      '<CompleteMultipartUpload>' +
      parts.map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${esc(p.etag)}</ETag></Part>`).join('') +
      '</CompleteMultipartUpload>';
    const res = await call('POST', `${objectUrl(b, key)}?uploadId=${encodeURIComponent(uploadId)}`, { body });
    if (res.status === 404) throw new Error('올리던 조각을 찾을 수 없어요');
  },
  async abortMultipart(b: Bucket, key: string, uploadId: string) {
    await call('DELETE', `${objectUrl(b, key)}?uploadId=${encodeURIComponent(uploadId)}`);
  },

  /** 파일 크기 (없으면 null) */
  async size(b: Bucket, key: string): Promise<number | null> {
    const res = await call('HEAD', objectUrl(b, key));
    return res.status === 404 ? null : Number(res.headers.get('content-length'));
  },
  async remove(b: Bucket, key: string) {
    await call('DELETE', objectUrl(b, key));
  },
  /** 버킷 옮기기 (공개 범위를 바꿀 때, 신고로 숨길 때) */
  async move(from: Bucket, to: Bucket, key: string) {
    if (from === to) return;
    await call('PUT', objectUrl(to, key), { headers: { 'x-amz-copy-source': `/${bucketName(from)}/${key}` } });
    await call('DELETE', objectUrl(from, key));
  },
};

/** 공개 버킷 파일 주소 (연결한 도메인 또는 r2.dev). 화면에서는 VITE_FILES_BASE_URL + 키로 같은 주소를 만듦 */
export const publicFileUrl = (key: string) => `${(Deno.env.get('FILES_BASE_URL') ?? '').replace(/\/$/, '')}/${key}`;
